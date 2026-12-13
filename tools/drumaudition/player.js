// The audition page's sound side (item 145, step 1). It reads the candidate drum sounds of
// data/drumCandidates/, loads the game's data with them added as extra drum types (dataLoader.js
// loadData({drumCandidates}), builder E's call), and plays hits and demo beats through the game's
// real Engine: each one is rendered silently with engine.renderOffline (the path the WAV export
// takes, so what is heard is what ships) and then played from memory.
//
// Nothing is rendered or played and no AudioContext exists before a button is pressed. With
// ?mute=1 everything still runs, but into a gain of 0 (no sound at all).
//
// Jon's own sample (per row, "Compare with my sample"): decoded in the browser only, kept in memory
// only (never saved, never sent anywhere, never put in a song). Its level is read only to match it
// to ours when "Match my sample's level" is on.
import { loadData } from '../../dataLoader.js';
import { createSong, createTrack, DRUM_BASE_PITCH } from '../../song/song.js';
import { applyEdit } from '../../song/edits.js';
import { Engine } from '../../engine/engine.js';

/** @typedef {import('../../song/song.js').Defs} Defs */

const RATE = 48000;
const TRACK = 't1';
const FOLDER = new URL('../../data/drumCandidates/', import.meta.url);
/** The game's wired layered kits (read only): a fresh kit's pads get their level match from here (gainDb). */
const WIRED = new URL('../../data/drumRecipes/', import.meta.url);
/** Builder E's test recipes of the layered voice (read only): shown under "Test sounds". */
const TEST_RECIPES = new URL('../voicecount/layeredRecipes.json', import.meta.url);
/** The recipe file of the stand-ins (also shown under "Test sounds"). */
const STANDINS = 'recipes-standins.json';
const LETTERS = 'ABCDEFGHIJ';
/** Velocity per beat letter. */
const BEAT_VEL = /** @type {Object<string, number>} */ ({ X: 1, x: 0.75, o: 0.5, '-': 0.3 });
/** Pads that ring long: their hits are rendered longer. */
const LONG_PADS = ['hatOpen', 'cymbal', 'cymbal2', 'bell', 'perc2'];
/** The game's defaults of a pad's Level and the kit's Volume (data/drumParams.json). */
const PAD_LEVEL = 0.8;
const KIT_VOLUME = 0.75;
/** Pad params of an old kit's pad that a fresh kit's option does not copy (the fresh kit sets its own). */
const NOT_COPIED = ['type', 'pan', 'group', 'cuts', 'selfCut'];
/** An old drum type's option has this sound id: 'old:' + its type id. */
const OLD = 'old:';
/** A sample of Jon's is played for at most this long (seconds). */
const SAMPLE_MAX_S = 12;
/** A sample file bigger than this is refused (bytes). */
const SAMPLE_MAX_BYTES = 40 * 1024 * 1024;

/**
 * @typedef {Object} Sound       a candidate sound of a recipe file
 * @property {string} id
 * @property {string} name
 * @property {string} for        the pad it is meant for
 * @property {number} rev
 * @property {string} about
 * @property {any} recipe
 * @property {string} file       the recipe file it came from
 * @property {boolean} test      a test sound (E's test recipes, the stand-ins)
 */

/**
 * @typedef {Object} KitPad
 * @property {string} pad
 * @property {string} sound      candidate id
 * @property {string} name       the pad's name in this kit
 * @property {number} option     0 = A, 1 = B, ... (a pad may offer several sounds)
 * @property {number} options    how many the pad offers
 * @property {string} [type]     an old drum type's id (the option plays a game drum type, not a candidate)
 * @property {string} [from]     the old kit (data/presets.json) whose pad settings it copies ('' = the drum's defaults)
 * @property {string} [fromPad]  that old kit's pad
 * @property {number} [trimDb]   a level change on the sheet, in dB (fresh kits)
 * @property {Object<string, number>} [params]  the pad params this option sets (fresh kits: level, and an old pad's settings)
 */

/**
 * @typedef {Object} Kit
 * @property {string} id
 * @property {string} name
 * @property {string} style
 * @property {number} wave
 * @property {number} bpm
 * @property {string} old        the game's kit preset id, or ''
 * @property {string} beat
 * @property {string} file
 * @property {Object<string, number>} params
 * @property {KitPad[]} pads
 * @property {string} problem    why its file could not be read, or ''
 * @property {Object<string, string>} beatPick   per pad: the option the new beat plays (sound id)
 * @property {boolean} fresh     a fresh 16-pad kit (item 149): pads at game level, may offer old drum types
 */

/**
 * One row of the page: one candidate sound on one pad of one kit (kit '' = in no kit yet).
 * @typedef {Object} Row
 * @property {string} key        kit/pad/sound
 * @property {string} kit        kit id ('' = none)
 * @property {string} kitName
 * @property {string} pad
 * @property {string} padName
 * @property {string} sound
 * @property {string} soundName
 * @property {number} rev
 * @property {string} about
 * @property {boolean} hasOld    the old kit has this pad
 * @property {string} group      the pad group it is shown in (kit/pad; a row alone: its own key)
 * @property {string} letter     its option letter ('' when the pad has only one)
 * @property {boolean} test      in the Test sounds section
 */

/**
 * A kit file's pads: each entry is {sound, name} or a list of them (options A, B, C...). An entry
 * may name an old drum type instead of a sound ({type, from, fromPad, name}) when knownType is given
 * (fresh kits). A sound or type offered twice on one pad is left out the second time.
 * Pure: the check calls it.
 * @param {any} file              the kit file
 * @param {string[]} padIds       the game's pads in order
 * @param {(pad: string) => string} padName
 * @param {(id: string) => boolean} known   is there a sound with this id
 * @param {string[]} problems     what was left out is added here
 * @param {string} kitName
 * @param {(id: string) => boolean} [knownType]  is there a game drum type with this id (none = old types refused)
 * @returns {KitPad[]}
 */
export function readKitPads(file, padIds, padName, known, problems, kitName, knownType) {
  /** @type {KitPad[]} */
  const out = [];
  for (const pad of padIds) {
    const entry = file && file.pads ? file.pads[pad] : null;
    if (!entry) continue;
    /** @type {Set<string>} */
    const seen = new Set();
    const list = (Array.isArray(entry) ? entry : [entry]).filter((p) => {
      if (!p) return false;
      if (typeof p.type === 'string') {
        if (!knownType || !knownType(p.type)) { problems.push(kitName + ' / ' + pad + ': no old drum called ' + p.type); return false; }
      } else if (typeof p.sound !== 'string') return false;
      else if (!known(p.sound)) { problems.push(kitName + ' / ' + pad + ': no sound called ' + p.sound); return false; }
      const id = typeof p.type === 'string' ? OLD + p.type : p.sound;
      if (seen.has(id)) { problems.push(kitName + ' / ' + pad + ': ' + id + ' is offered twice (the second is left out)'); return false; }
      seen.add(id);
      return true;
    });
    list.forEach((p, i) => {
      /** @type {KitPad} */
      const k = {
        pad, sound: typeof p.type === 'string' ? OLD + p.type : p.sound, name: typeof p.name === 'string' && p.name ? p.name : padName(pad), option: i, options: list.length,
      };
      if (typeof p.type === 'string') {
        k.type = p.type;
        k.from = typeof p.from === 'string' ? p.from : '';
        k.fromPad = typeof p.fromPad === 'string' && p.fromPad ? p.fromPad : pad;
      }
      if (Number.isFinite(p.trimDb)) k.trimDb = Number(p.trimDb);
      out.push(k);
    });
  }
  return out;
}

/** @returns {Promise<any>} */
async function readJson(/** @type {string} */ name) {
  const r = await fetch(new URL(name, FOLDER));
  if (!r.ok) throw new Error(name + ' could not be read (' + r.status + ')');
  return r.json();
}

export class Auditioner {
  /** @param {boolean} muted */
  constructor(muted) {
    this.muted = muted;
    /** @type {Defs|null} */
    this.defs = null;
    /** @type {Engine|null} */
    this.engine = null;
    /** @type {any} */
    this.index = null;
    /** @type {Kit[]} */
    this.kits = [];
    /** @type {Sound[]} */
    this.sounds = [];
    /** @type {Row[]} */
    this.rows = [];
    /** @type {string[]} problems found while loading (shown on the page) */
    this.problems = [];
    /** true when the candidates could be added to the game's data */
    this.candidatesLoaded = false;
    /** @type {AudioContext|null} made on the first press only */
    this.ctx = null;
    /** @type {GainNode|null} */
    this.out = null;
    /** @type {Set<{src: AudioBufferSourceNode, gain: GainNode}>} */
    this.playing = new Set();
    /** @type {Map<string, {buffer: AudioBuffer, peak: number, loud: number}>} rendered sounds by key */
    this.cache = new Map();
    /** @type {Promise<any>} renders run one at a time */
    this.queue = Promise.resolve();
    /** renders made (for checks) */
    this.renders = 0;
    /** sounds started (for checks) */
    this.started = 0;
    /** @type {Map<string, {name: string, buffer: AudioBuffer, loud: number}>} Jon's samples by row key: memory only */
    this.samples = new Map();
    /** a play request number: a newer press wins over a render still running */
    this.ticket = 0;
    /** @type {Map<string, number>} a wired layered sound's level match (its kit file's gainDb), by sound id */
    this.wiredDb = new Map();
    /** @type {Sound[]} the old drum types fresh kits offer (id 'old:<type>'; never added as candidates) */
    this.oldSounds = [];
  }

  /** @returns {Promise<void>} */
  async load() {
    this.index = await readJson('index.json');
    const files = Array.isArray(this.index.recipes) ? this.index.recipes.slice() : [];
    if (!files.includes(STANDINS)) files.push(STANDINS);
    for (const f of files) {
      try {
        const data = await readJson(String(f));
        for (const s of Array.isArray(data.sounds) ? data.sounds : []) {
          if (!s || typeof s.id !== 'string') continue;
          if (this.sounds.some((x) => x.id === s.id)) { this.problems.push(f + ': the id ' + s.id + ' is used twice (the second is left out)'); continue; }
          this.sounds.push({
            id: s.id, name: typeof s.name === 'string' && s.name ? s.name : s.id, for: typeof s.for === 'string' ? s.for : '',
            rev: Number.isFinite(s.rev) ? Number(s.rev) : 1, about: typeof s.about === 'string' ? s.about : '', recipe: s.recipe || {}, file: String(f),
            test: f === STANDINS,
          });
        }
      } catch (err) {
        this.problems.push(err instanceof Error ? err.message : String(err));
      }
    }
    // Builder E's test recipes (tools/voicecount/layeredRecipes.json), read only.
    try {
      const r = await fetch(TEST_RECIPES);
      const t = r.ok ? await r.json() : { candidates: [] };
      for (const c of Array.isArray(t.candidates) ? t.candidates : []) {
        if (!c || typeof c.id !== 'string' || this.sounds.some((x) => x.id === c.id)) continue;
        this.sounds.push({ id: c.id, name: String(c.name || c.id), for: typeof c.icon === 'string' ? c.icon : 'kick', rev: 1,
          about: 'Builder E\'s test recipe for the new drum voice (not tuned by ear).', recipe: c.recipe || {}, file: 'layeredRecipes.json', test: true });
      }
    } catch (err) {
      this.problems.push('The test recipes could not be read.');
    }
    // The wired kits' level match (fresh kits play at game level).
    try {
      const wi = await (await fetch(new URL('index.json', WIRED))).json();
      for (const f of Array.isArray(wi.files) ? wi.files : []) {
        const w = await (await fetch(new URL(String(f), WIRED))).json();
        const g = Number(w.gainDb) || 0;
        for (const s of Array.isArray(w.sounds) ? w.sounds : []) if (s && typeof s.id === 'string') this.wiredDb.set(s.id, g);
      }
    } catch (err) {
      this.problems.push('The game\'s kit levels (data/drumRecipes/) could not be read: fresh kits play their sounds as written.');
    }
    const candidates = this.sounds.map((s) => ({ id: s.id, name: s.name, icon: s.for || 'kick', recipe: s.recipe }));
    let data;
    try {
      data = await loadData({ drumCandidates: candidates });
      this.candidatesLoaded = true;
    } catch (err) {
      this.problems.push('The new sounds could not be added to the game (' + (err instanceof Error ? err.message : String(err)) + '): only the old sounds play.');
      data = await loadData();
    }
    this.defs = data.defs;
    // Never started: it only renders into memory. Its own mute and volume do not matter here.
    this.engine = new Engine({ muted: true, volume: 0, data: data.engine });
    for (const k of Array.isArray(this.index.kits) ? this.index.kits : []) {
      /** @type {Kit} */
      const kit = {
        id: String(k.id), name: String(k.name || k.id), style: String(k.style || ''), wave: Number(k.wave) || 0,
        bpm: Number(k.bpm) || 120, old: typeof k.old === 'string' ? k.old : '', beat: String(k.beat || ''),
        file: typeof k.file === 'string' ? k.file : '', params: {}, pads: [], problem: '', beatPick: {}, fresh: k.fresh === true,
      };
      if (kit.old && !this.oldPreset(kit.old)) { this.problems.push(kit.name + ': no old kit called ' + kit.old); kit.old = ''; }
      if (kit.file) {
        try {
          const f = await readJson(kit.file);
          kit.params = f.params && typeof f.params === 'object' ? f.params : {};
          kit.pads = readKitPads(f, this.padIds(), (pad) => this.padName(pad), (id) => this.sounds.some((s) => s.id === id), this.problems, kit.name,
            kit.fresh ? (id) => id !== 'swell' && this.typeOf(id) >= 0 : undefined);
          for (const p of kit.pads) {
            if (p.option === 0) kit.beatPick[p.pad] = p.sound;
            if (p.type && !this.oldSounds.some((s) => s.id === p.sound)) {
              const t = /** @type {Defs} */ (this.defs).drums.types[this.typeOf(p.type)];
              this.oldSounds.push({ id: p.sound, name: t ? t.name : p.type, for: p.pad, rev: 1, about: 'A game drum type of before item 145.', recipe: null, file: '', test: false });
            }
            p.params = kit.fresh ? this.optionParams(kit, p) : {};
          }
        } catch (err) {
          kit.problem = err instanceof Error ? err.message : String(err);
          this.problems.push(kit.name + ': ' + kit.problem);
        }
      }
      this.kits.push(kit);
    }
    // The rows: every kit's pads (each option a row), the sounds no kit uses yet, then the test sounds.
    const used = new Set();
    for (const kit of this.kits) {
      for (const p of kit.pads) {
        const s = /** @type {Sound} */ (this.soundOf(p.sound));
        used.add(s.id);
        // A fresh kit's pad group is named by its slot ("Pad 2: Kick 2"), each option card by its own name.
        const row = kit.fresh
          ? this.rowOf(kit, p.pad, 'Pad ' + (this.padIds().indexOf(p.pad) + 1) + ': ' + this.padName(p.pad), Object.assign({}, s, { name: p.name }), false)
          : this.rowOf(kit, p.pad, p.name, s, false);
        row.group = kit.id + '/' + p.pad;
        row.letter = p.options > 1 ? LETTERS[p.option] || String(p.option + 1) : '';
        this.rows.push(row);
      }
    }
    for (const s of this.sounds) if (!used.has(s.id) && !s.test) this.rows.push(this.rowOf(null, s.for, this.padName(s.for), s, false));
    for (const s of this.sounds) if (s.test) this.rows.push(this.rowOf(null, s.for, this.padName(s.for), s, true));
  }

  /**
   * @param {Kit|null} kit
   * @param {string} pad
   * @param {string} padName
   * @param {Sound} s
   * @param {boolean} test
   * @returns {Row}
   */
  rowOf(kit, pad, padName, s, test) {
    const old = kit && kit.old ? kit.old : 'kit-init';
    const key = (kit ? kit.id : test ? 'test' : '') + '/' + pad + '/' + s.id;
    return {
      key, kit: kit ? kit.id : '', kitName: kit ? kit.name : test ? 'Test sounds' : 'In no kit yet',
      pad, padName: padName || pad, sound: s.id, soundName: s.name, rev: s.rev, about: s.about,
      hasOld: this.padIds().includes(pad) && (!kit || !!kit.old) && !!this.oldPreset(old),
      group: (kit ? kit.id : test ? 'test' : '') + '/' + pad, letter: '', test,
    };
  }

  /**
   * Which option of a pad the new beat plays.
   * @param {string} kitId @param {string} pad @param {string} sound
   * @returns {void}
   */
  pickForBeat(kitId, pad, sound) {
    const kit = this.kits.find((k) => k.id === kitId);
    if (kit) kit.beatPick[pad] = sound;
  }

  /** @param {string} id @returns {Sound|null} a candidate sound or an old drum type ('old:<type>') */
  soundOf(id) {
    return this.sounds.find((x) => x.id === id) || this.oldSounds.find((x) => x.id === id) || null;
  }

  /**
   * The pad params a fresh kit's option sets (relative names: level, tune, ...). A layered sound: its
   * wired kit's level match as pad Level (as it will play in the game). An old drum type: the old
   * kit pad's own params (not its type, pan or choke settings), with the old kit's Volume, Tune and
   * Decay folded in (its Drive cannot be). Then trimDb on the Level.
   * @param {Kit} kit
   * @param {KitPad} p
   * @returns {Object<string, number>}
   */
  optionParams(kit, p) {
    /** @type {Object<string, number>} */
    const out = {};
    let level = PAD_LEVEL;
    if (p.type) {
      const from = p.from ? this.oldPreset(p.from) : null;
      if (p.from && !from) this.problems.push(kit.name + ' / ' + p.pad + ': no old kit called ' + p.from);
      /** @type {Object<string, number>} */
      const fp = from && from.params ? from.params : {};
      const src = p.fromPad || p.pad;
      if (from) {
        const t = typeof fp[src + '.type'] === 'number' ? fp[src + '.type'] : this.padTypeIndex(src);
        if (t !== this.typeOf(p.type)) this.problems.push(kit.name + ' / ' + p.pad + ': ' + p.from + ' does not play ' + p.type + ' on its ' + src + ' pad');
      }
      for (const k of Object.keys(fp)) {
        if (!k.startsWith(src + '.')) continue;
        const rel = k.slice(src.length + 1);
        if (!NOT_COPIED.includes(rel)) out[rel] = fp[k];
      }
      if (typeof out.level === 'number') level = out.level;
      level *= (typeof fp['kit.volume'] === 'number' ? fp['kit.volume'] : KIT_VOLUME) / KIT_VOLUME;
      if (typeof fp['kit.tune'] === 'number' && fp['kit.tune'] !== 0) out.tune = (out.tune || 0) + fp['kit.tune'];
      if (typeof fp['kit.decay'] === 'number' && fp['kit.decay'] !== 1) out.decay = Math.round((typeof out.decay === 'number' ? out.decay : 1) * fp['kit.decay'] * 1000) / 1000;
    } else {
      level *= Math.pow(10, (this.wiredDb.get(p.sound) || 0) / 20);
    }
    level *= Math.pow(10, (p.trimDb || 0) / 20);
    if (level > 1) this.problems.push(kit.name + ' / ' + p.pad + ' / ' + p.name + ': its level would be ' + level.toFixed(2) + ', over the pad\'s most (1)');
    out.level = Math.round(Math.min(1, level) * 1000) / 1000;
    return out;
  }

  /** @param {string} pad @returns {number} the drum type a pad plays by default (the one it is named after) */
  padTypeIndex(pad) {
    const p = this.defs ? this.defs.drums.pads.find((/** @type {any} */ x) => x.id === pad) : null;
    return this.typeOf(p && p.plays ? p.plays : pad);
  }

  /** @returns {string[]} the game's pad ids in order */
  padIds() {
    return this.defs ? this.defs.drums.pads.map((/** @type {any} */ p) => p.id) : [];
  }

  /** @param {string} pad @returns {string} */
  padName(pad) {
    const p = this.defs ? this.defs.drums.pads.find((/** @type {any} */ x) => x.id === pad) : null;
    return p ? p.name : pad;
  }

  /** @param {string} id @returns {any} the game's kit preset */
  oldPreset(id) {
    return this.defs ? this.defs.presets.drums.find((/** @type {any} */ p) => p.id === id) || null : null;
  }

  /** @param {string} id @returns {number} the drum type index of a sound */
  typeOf(id) {
    return this.defs ? this.defs.drums.types.findIndex((/** @type {any} */ t) => t.id === id) : -1;
  }

  /**
   * A one-track song with a drum kit set up: 'old' = the game's kit as it is, 'new' = the kit's
   * params with its pads on the candidate sounds (a pad with no new sound plays today's drum).
   * @param {Kit|null} kit   null = a plain drum track (a sound in no kit)
   * @param {'old'|'new'} which
   * @param {{pad: string, sound: string}|null} [one]  for a sound in no kit: put it on this pad
   * @returns {any}
   */
  songFor(kit, which, one) {
    const defs = /** @type {Defs} */ (this.defs);
    const song = createSong(defs);
    if (applyEdit(song, { op: 'trackAdd', track: createTrack(defs, 'drums', TRACK, 'Drums', 0), index: 0 }, defs) === null) throw new Error('trackAdd refused');
    /** @type {any} */
    let edit = null;
    if (which === 'old') {
      const p = this.oldPreset(kit && kit.old ? kit.old : 'kit-init');
      if (!p) throw new Error('no old kit');
      /** @type {Object<string, any>} */
      const params = Object.assign({}, p.params || {});
      // A game kit on wired layered sounds (the "2" kits): this page plays those sounds as candidates,
      // without their kit's level match, so the match is put on the pad's Level (as the game plays it).
      // Kits on old drum types only are untouched.
      for (const pad of this.padIds()) {
        const t = params[pad + '.type'];
        const ty = typeof t === 'number' && this.defs ? this.defs.drums.types[t] : null;
        const g = ty ? this.wiredDb.get(ty.id) : undefined;
        if (g === undefined) continue;
        const lv = typeof params[pad + '.level'] === 'number' ? params[pad + '.level'] : PAD_LEVEL;
        params[pad + '.level'] = Math.round(Math.min(1, lv * Math.pow(10, g / 20)) * 1000) / 1000;
      }
      edit = { op: 'patchLoad', trackId: TRACK, params, padNames: p.padNames, padSounds: p.padSounds };
    } else {
      /** @type {Object<string, any>} */
      const params = Object.assign({}, kit ? kit.params : {});
      /** @type {Object<string, string>} */
      const names = {};
      // One option per pad: the one asked for, else the beat's pick.
      /** @type {{pad: string, sound: string, name: string, type?: string, params?: Object<string, number>}[]} */
      const pads = [];
      if (kit) for (const p of kit.pads) if (one ? (p.pad === one.pad ? p.sound === one.sound : kit.beatPick[p.pad] === p.sound) : kit.beatPick[p.pad] === p.sound) pads.push(p);
      if (one && !pads.some((p) => p.pad === one.pad)) pads.push({ pad: one.pad, sound: one.sound, name: '' });
      for (const p of pads) {
        const t = this.typeOf(p.type || p.sound);
        if (t < 0) throw new Error('the sound ' + p.sound + ' is not a drum type (the new sounds did not load)');
        for (const k of Object.keys(p.params || {})) params[p.pad + '.' + k] = /** @type {Object<string, number>} */ (p.params)[k];
        params[p.pad + '.type'] = t;
        if (p.name) names[p.pad] = p.name;
      }
      edit = { op: 'patchLoad', trackId: TRACK, params, padNames: names };
    }
    if (applyEdit(song, edit, defs) === null) throw new Error('patchLoad refused');
    return song;
  }

  /**
   * Renders hits into memory through the real engine (one render at a time), cached by key.
   * @param {string} key
   * @param {any} song
   * @param {{t: number, pad: string, vel: number}[]} hits   t in seconds
   * @param {number} seconds
   * @returns {Promise<{buffer: AudioBuffer, peak: number, loud: number}>}
   */
  render(key, song, hits, seconds) {
    const have = this.cache.get(key);
    if (have) return Promise.resolve(have);
    const ids = this.padIds();
    const job = this.queue.then(async () => {
      const again = this.cache.get(key);
      if (again) return again;
      /** @type {any[]} */
      const events = [];
      for (const h of hits) {
        const pitch = DRUM_BASE_PITCH + ids.indexOf(h.pad);
        events.push({ time: h.t, type: 'noteOn', trackId: TRACK, pitch, vel: h.vel });
        events.push({ time: h.t + 0.05, type: 'noteOff', trackId: TRACK, pitch });
      }
      events.sort((a, b) => a.time - b.time);
      const full = await /** @type {Engine} */ (this.engine).renderOffline(/** @type {Defs} */ (this.defs), song, events, seconds, RATE);
      this.renders++;
      const out = { buffer: trim(full), peak: peakOf(full), loud: loudOf(full), rms: rmsOf(full, Math.min(seconds, hits.reduce((m, h) => Math.max(m, h.t), 0) + 0.5)) };
      this.cache.set(key, out);
      return out;
    });
    this.queue = job.catch(() => null);
    return job;
  }

  /**
   * A single sound of a row: new or old, at a velocity, once or four quick hits.
   * @param {Row} row
   * @param {'new'|'old'} which
   * @param {number} vel
   * @param {boolean} [four]
   * @returns {Promise<{buffer: AudioBuffer, peak: number, loud: number}>}
   */
  renderRow(row, which, vel, four) {
    const kit = this.kits.find((k) => k.id === row.kit) || null;
    const song = this.songFor(kit, which, { pad: row.pad, sound: row.sound });
    const len = LONG_PADS.includes(row.pad) ? 5 : 2.5;
    const gap = 60 / ((kit ? kit.bpm : 120) * 4);
    const hits = four ? [0, 1, 2, 3].map((i) => ({ t: i * gap, pad: row.pad, vel })) : [{ t: 0, pad: row.pad, vel }];
    return this.render([which, row.key, vel, four ? 4 : 1].join('|'), song, hits, len + (four ? 3 * gap : 0));
  }

  /**
   * A kit's demo beat: two bars at its own tempo.
   * @param {Kit} kit
   * @param {'new'|'old'} which
   * @returns {Promise<{buffer: AudioBuffer, peak: number, loud: number}>}
   */
  renderDemo(kit, which) {
    const { hits, seconds } = this.demoHits(kit);
    const picks = which === 'new' ? Object.keys(kit.beatPick).sort().map((p) => kit.beatPick[p]).join(',') : '';
    return this.render(['demo', which, kit.id, kit.beat, picks].join('|'), this.songFor(kit, which), hits, seconds);
  }

  /**
   * A kit's demo beat as hits (item 149 stage 3: the check plays the same hits through the game).
   * @param {Kit} kit
   * @returns {{hits: {t: number, pad: string, vel: number}[], seconds: number}}
   */
  demoHits(kit) {
    const beat = (this.index.beats || {})[kit.beat] || {};
    const step = 60 / (kit.bpm * 4);
    /** @type {{t: number, pad: string, vel: number}[]} */
    const hits = [];
    for (const pad of Object.keys(beat)) {
      if (!this.padIds().includes(pad)) continue;
      const line = String(beat[pad]);
      for (let i = 0; i < Math.min(32, line.length); i++) {
        const v = BEAT_VEL[line[i]];
        if (v) hits.push({ t: i * step, pad, vel: v });
      }
    }
    return { hits, seconds: 32 * step + 2.5 };
  }

  /**
   * Makes the AudioContext (inside a press, so the browser lets it sound).
   * @returns {void}
   */
  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.out = this.ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 1;
    this.out.connect(this.ctx.destination);
  }

  /**
   * Plays a buffer now (everything playing before stops first).
   * @param {AudioBuffer} buffer
   * @param {number} gain
   * @param {number} [maxS]
   * @returns {void}
   */
  playBuffer(buffer, gain, maxS) {
    this.stopAll();
    if (!this.ctx || !this.out) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(this.out);
    const entry = { src, gain: g };
    this.playing.add(entry);
    src.onended = () => { this.playing.delete(entry); g.disconnect(); };
    src.start();
    if (maxS) src.stop(this.ctx.currentTime + maxS);
    this.started++;
  }

  /** Every sound stops now (a 10 ms fade, no click). @returns {void} */
  stopAll() {
    this.ticket++;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const e of this.playing) {
      try {
        e.gain.gain.cancelScheduledValues(now);
        e.gain.gain.setValueAtTime(e.gain.gain.value, now);
        e.gain.gain.linearRampToValueAtTime(0, now + 0.01);
        e.src.stop(now + 0.012);
      } catch (err) { /* already stopped */ }
      e.src.onended = null;
      e.gain.disconnect();
    }
    this.playing.clear();
  }

  /** @returns {number} sounds playing now */
  playingCount() {
    return this.playing.size;
  }

  /**
   * Presses a play button: wakes the sound, renders (or takes from memory), plays.
   * The level match: gain < 1 brings the louder of two down to the quieter (never up: no clipping).
   * @param {() => Promise<{buffer: AudioBuffer, peak: number, loud: number}>} make
   * @param {() => Promise<number>} [gainOf]   the gain to play it at (default 1)
   * @returns {Promise<{buffer: AudioBuffer, peak: number, loud: number}|null>} null when a newer press won
   */
  async press(make, gainOf) {
    this.wake();
    this.stopAll();
    const mine = this.ticket;
    const r = await make();
    const gain = gainOf ? await gainOf() : 1;
    if (mine !== this.ticket) return r;
    this.playBuffer(r.buffer, gain);
    return r;
  }

  /**
   * Reads one of Jon's own sample files into memory (never saved, never sent).
   * @param {string} key   the row
   * @param {File} file
   * @returns {Promise<string>} '' or why it could not be read
   */
  async loadSample(key, file) {
    if (file.size > SAMPLE_MAX_BYTES) return 'That file is too big (over 40 MB).';
    try {
      const bytes = await file.arrayBuffer();
      // Decoded without an AudioContext of its own: nothing is started by picking a file.
      const buffer = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(bytes);
      this.samples.set(key, { name: file.name, buffer, loud: loudOf(buffer) });
      return '';
    } catch (err) {
      return 'That file could not be read as sound.';
    }
  }

  /** @param {string} key @returns {void} */
  forgetSample(key) {
    this.samples.delete(key);
  }

  /**
   * Plays Jon's sample of a row.
   * @param {Row} row
   * @param {boolean} match   bring the louder of ours (medium hit) and his down to the other
   * @returns {Promise<boolean>}
   */
  async playSample(row, match) {
    const s = this.samples.get(row.group);
    if (!s) return false;
    this.wake();
    this.stopAll();
    const mine = this.ticket;
    let gain = 1;
    if (match) {
      const ours = await this.renderRow(row, 'new', 0.7);
      gain = Math.min(1, Math.pow(10, (ours.loud - s.loud) / 20));
    }
    if (mine !== this.ticket) return true;
    this.playBuffer(s.buffer, gain, SAMPLE_MAX_S);
    return true;
  }

  /**
   * Ours for the A/B: the new medium hit, brought down to Jon's sample when matching.
   * @param {Row} row
   * @param {boolean} match
   * @returns {Promise<number>}
   */
  async oursGainAgainstSample(row, match) {
    const s = this.samples.get(row.group);
    if (!match || !s) return 1;
    const ours = await this.renderRow(row, 'new', 0.7);
    return Math.min(1, Math.pow(10, (s.loud - ours.loud) / 20));
  }

  /**
   * The gain that brings one side of a row (new or old) to the other's loudness (medium hits), or 1.
   * @param {Row} row
   * @param {'new'|'old'} which
   * @returns {Promise<number>}
   */
  async fairGain(row, which) {
    if (!row.hasOld) return 1;
    const a = await this.renderRow(row, 'new', 0.7);
    const b = await this.renderRow(row, 'old', 0.7);
    const me = which === 'new' ? a : b;
    const other = which === 'new' ? b : a;
    if (me.peak <= 0 || other.peak <= 0) return 1;
    return Math.min(1, Math.pow(10, (other.loud - me.loud) / 20));
  }
}

/**
 * The buffer cut after its last sound (-80 dB) plus 20 ms.
 * @param {AudioBuffer} b
 * @returns {AudioBuffer}
 */
function trim(b) {
  const L = b.getChannelData(0);
  const R = b.numberOfChannels > 1 ? b.getChannelData(1) : L;
  let end = L.length - 1;
  while (end > 0 && Math.abs(L[end]) < 1e-4 && Math.abs(R[end]) < 1e-4) end--;
  const n = Math.min(L.length, Math.max(1, end + Math.round(0.02 * b.sampleRate)));
  if (n >= L.length) return b;
  const out = new AudioBuffer({ length: n, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
  for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(b.getChannelData(c).subarray(0, n), c);
  return out;
}

/**
 * The loudest sample (0..).
 * @param {AudioBuffer} b
 * @returns {number}
 */
function peakOf(b) {
  let p = 0;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > p) p = v; }
  }
  return p;
}

/**
 * The level of the first `seconds` as a whole (RMS of both channels), in dB: a demo beat's overall loudness.
 * @param {AudioBuffer} b
 * @param {number} seconds
 * @returns {number}
 */
export function rmsOf(b, seconds) {
  const L = b.getChannelData(0);
  const R = b.numberOfChannels > 1 ? b.getChannelData(1) : L;
  const n = Math.max(1, Math.min(L.length, Math.round(seconds * b.sampleRate)));
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (L[i] * L[i] + R[i] * R[i]) * 0.5;
  return sum > 0 ? 10 * Math.log10(sum / n) : -200;
}

/**
 * A drum's loudness: the loudest 50 ms stretch (RMS of both channels), in dB.
 * @param {AudioBuffer} b
 * @returns {number}
 */
export function loudOf(b) {
  const L = b.getChannelData(0);
  const R = b.numberOfChannels > 1 ? b.getChannelData(1) : L;
  const win = Math.max(1, Math.round(0.05 * b.sampleRate));
  const hop = Math.max(1, Math.round(0.01 * b.sampleRate));
  // Running sums of squares, so each window costs nothing.
  const sq = new Float64Array(L.length + 1);
  for (let i = 0; i < L.length; i++) sq[i + 1] = sq[i] + (L[i] * L[i] + R[i] * R[i]) * 0.5;
  let best = 0;
  for (let a = 0; a + win <= L.length || a === 0; a += hop) {
    const e = Math.min(L.length, a + win);
    const ms = (sq[e] - sq[a]) / Math.max(1, e - a);
    if (ms > best) best = ms;
    if (e >= L.length) break;
  }
  return best > 0 ? 10 * Math.log10(best) : -200;
}
