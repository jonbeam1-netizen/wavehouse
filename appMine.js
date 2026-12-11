// Batch 3 (item 22 L): the player's own presets, "My sounds". What the actions mean:
//
//   Save as my preset   (the instrument window's preset bar, and the instrument's ⋯ menu in the
//                       sequencer) asks for a name; Save keeps the instrument's sound as it is now
//                       (every param, a synth's routes and LFO shapes, a sampler's built-in sound) in
//                       My sounds on this PC. A name already in My sounds for that kind is replaced
//                       (the question says so first). The instrument then carries that name in the
//                       song (one small edit, so friends see it too).
//   My sounds           in the Browser: a click hears it, a double-click (or its arrow, or a drag)
//                       loads it, exactly as a built-in sound (its id is "mine:<id>", view/soundBank.js),
//                       so loading it is a normal preset load: the whole patch and its name travel to
//                       friends in that one edit, whether or not they have it on their PC.
//   rename, delete      kept on this PC only. Delete asks first ("Delete" / "Keep"); the one deleted
//                       last can be brought back ("Bring back") until the next delete.
//   export, import      one preset or all of them to a file (.whpreset.json); a file picked is read and
//                       every preset in it checked by the song's own rules (myPresets.js) before it is
//                       added; a name already taken gets a number. A file that is not presets, too big
//                       or broken is refused with a sentence why.
// The words are in data/hints.json ("screen": mine.*). Storage: myPresets.js (its own entry, why there).

import {
  loadMine, saveMine, presetFromTrack, cleanName, newMineId, freeMineName, mineToText, mineFileName,
  readPresetFile, mineLimits,
} from './myPresets.js';
import { MINE } from './view/soundBank.js';
import { startDownload } from './view/download.js';
import * as A from './input/actions.js';

/** @typedef {import('./myPresets.js').MyPreset} MyPreset */
/** @typedef {import('./song/song.js').Track} Track */
/** @typedef {import('./song/song.js').Defs} Defs */

/**
 * @typedef {Object} MineDeps
 * @property {Defs} defs                    defs.mine is set here: the list soundEntry finds "mine:<id>" in
 * @property {import('./song/store.js').Store} store
 * @property {import('./uiState.js').UiState} ui
 * @property {(what: string) => void} redraw
 * @property {(text: string, error?: boolean) => void} say   the top bar's line
 * @property {any} [filesConfig]            data/files.json ("myPresets": the limits)
 * @property {Object<string, any>} [words]  data/hints.json "screen"
 * @property {any} [storage]                localStorage (a stand-in in the checks); null = none
 */

/**
 * @param {MineDeps} deps
 * @returns {{handle: (type: string, action: any) => boolean, list: () => MyPreset[], reload: () => void}}
 */
export function createMineActions(deps) {
  const { defs, store, ui, redraw } = deps;
  const lim = mineLimits(deps.filesConfig);
  const storage = deps.storage === undefined ? (typeof localStorage === 'undefined' ? null : localStorage) : deps.storage;
  /** @type {MyPreset[]} */
  const list = loadMine(defs, storage, deps.filesConfig);
  /** @type {any} */ (defs).mine = list;
  ui.mine.count = list.length;

  /**
   * A line of data/hints.json "screen", with {name} places filled in.
   * @param {string} key
   * @param {string} fallback
   * @param {Object<string, string|number>} [fill]
   * @returns {string}
   */
  function word(key, fallback, fill) {
    const w = deps.words || {};
    let text = typeof w['mine.' + key] === 'string' ? w['mine.' + key] : fallback;
    if (fill) for (const k of Object.keys(fill)) text = text.split('{' + k + '}').join(String(fill[k]));
    return text;
  }

  /**
   * @param {string} text
   * @param {boolean} [error]
   * @returns {void}
   */
  function note(text, error) {
    ui.mine.note = { text, error: !!error };
    deps.say(text, error);
  }

  /** The list changed: keep it, draw it again. @returns {''|'tooBig'|'blocked'} */
  function changed() {
    const why = saveMine(list, storage, deps.filesConfig);
    ui.mine.count = list.length;
    ui.mine.version++;
    redraw('browser');
    return why;
  }

  /** @param {''|'tooBig'|'blocked'} why @returns {string} */
  function whyText(why) {
    return why === 'tooBig' ? word('full', 'My sounds is full (it may hold about 2 MB). Delete some first.') : word('blocked', 'This browser does not let the game keep things (a private window?), so it is not kept.');
  }

  /** @param {string} id @returns {number} */
  function indexOf(id) {
    return list.findIndex((p) => p.id === id);
  }

  /**
   * The name the question starts with: the sound's name now, else the instrument's.
   * @param {Track} t
   * @returns {string}
   */
  function startName(t) {
    const p = ui.patch[t.id];
    const n = p && p.name && !/^Init( Sampler)?$/.test(p.name) ? p.name : t.name;
    return cleanName(n, lim.maxNameLength) || 'My sound';
  }

  /**
   * The kind of sound ("bass", "lead"...) of the preset the instrument was loaded from, if known.
   * @param {Track} t
   * @returns {string}
   */
  function tagOf(t) {
    const p = ui.patch[t.id];
    const id = p ? p.id : '';
    if (!id) return '';
    if (id.startsWith(MINE)) { const m = list.find((x) => MINE + x.id === id); return m ? m.tag : ''; }
    const pool = t.kind === 'synth' ? defs.presets.synth : defs.presets.sampler || [];
    const b = pool.find((x) => x.id === id);
    return b && typeof b.tag === 'string' ? b.tag : '';
  }

  /** @returns {void} */
  function closeOthers() {
    ui.presetOpen = false;
    ui.seqMenu = null;
    ui.menu = '';
  }

  /**
   * Saves the asked-for instrument's sound under the name.
   * @param {string} typed
   * @returns {void}
   */
  function save(typed) {
    const ask = ui.mine.ask;
    if (!ask) return;
    const t = store.song.tracks[ask.trackId];
    if (!t || (t.kind !== 'synth' && t.kind !== 'sampler')) { ui.mine.ask = null; redraw('all'); return; }
    const name = cleanName(typed, lim.maxNameLength);
    if (!name) { note(word('noName', 'Type a name first.'), true); redraw('top'); return; }
    const same = list.findIndex((p) => p.kind === t.kind && p.name.toLowerCase() === name.toLowerCase());
    if (same < 0 && list.length >= lim.maxCount) { note(word('tooMany', 'My sounds is full ({n} sounds). Delete some first.', { n: lim.maxCount }), true); redraw('top'); return; }
    const id = same >= 0 ? list[same].id : newMineId(list);
    const made = presetFromTrack(t, name, defs, { id, tag: tagOf(t), config: deps.filesConfig });
    if (!made.preset) { note(word('cannot', 'This sound could not be kept.'), true); redraw('top'); return; }
    const before = same >= 0 ? list[same] : null;
    if (same >= 0) list[same] = made.preset; else list.push(made.preset);
    const why = changed();
    if (why) {
      if (same >= 0 && before) list[same] = before; else list.pop();
      changed();
      note(whyText(why), true);
      redraw('top');
      return;
    }
    ui.mine.ask = null;
    // The instrument is now called after it, in the song (friends see the name too).
    const named = { id: MINE + id, name };
    if (!t.preset || t.preset.id !== named.id || t.preset.name !== named.name) store.request({ op: 'trackSet', trackId: t.id, key: 'preset', value: named });
    ui.patch[t.id] = { id: named.id, name, changed: false };
    note(word(same >= 0 ? 'replaced' : 'saved', same >= 0 ? 'Replaced “{name}” in My sounds.' : 'Saved to My sounds: “{name}”.', { name })
      + (made.soundLeft ? ' ' + word('soundLeft', 'Its sound file stays in this song: the preset keeps the sampler’s settings.') : ''));
    redraw('all');
  }

  /**
   * @param {string} id
   * @param {string} typed
   * @returns {void}
   */
  function rename(id, typed) {
    const i = indexOf(id);
    ui.mine.renaming = '';
    if (i < 0) { redraw('browser'); return; }
    const name = cleanName(typed, lim.maxNameLength);
    if (!name || name === list[i].name) { redraw('browser'); return; }
    const old = list[i];
    list[i] = Object.assign({}, old, { name: freeMineName(list, name, old.kind, old.id, lim.maxNameLength) });
    const why = changed();
    if (why) { list[i] = old; changed(); note(whyText(why), true); }
  }

  /**
   * @param {string} id
   * @param {boolean} sure
   * @returns {void}
   */
  function remove(id, sure) {
    const i = indexOf(id);
    if (i < 0) { ui.mine.confirm = ''; redraw('browser'); return; }
    if (!sure) { ui.mine.confirm = id; ui.mine.renaming = ''; redraw('browser'); return; }
    const [gone] = list.splice(i, 1);
    ui.mine.confirm = '';
    const why = changed();
    if (why) { list.splice(i, 0, gone); changed(); note(whyText(why), true); return; }
    ui.mine.gone = { preset: gone, index: i };
    note(word('deleted', 'Deleted “{name}” from My sounds.', { name: gone.name }));
    redraw('browser');
  }

  /** @returns {void} */
  function bringBack() {
    const g = ui.mine.gone;
    if (!g) return;
    ui.mine.gone = null;
    if (indexOf(g.preset.id) >= 0 || list.length >= lim.maxCount) { redraw('browser'); return; }
    const p = Object.assign({}, g.preset, { name: freeMineName(list, g.preset.name, g.preset.kind, '', lim.maxNameLength) });
    list.splice(Math.min(g.index, list.length), 0, p);
    const why = changed();
    if (why) { list.splice(list.indexOf(p), 1); changed(); note(whyText(why), true); return; }
    note(word('back', '“{name}” is back in My sounds.', { name: p.name }));
  }

  /** @param {string} id @returns {void} */
  function exportOne(id) {
    const items = id ? list.filter((p) => p.id === id) : list.slice();
    if (!items.length) { note(word('nothing', 'Nothing in My sounds to save yet.'), true); redraw('browser'); return; }
    const name = mineFileName(id ? items[0].name : word('allFile', 'My sounds'));
    startDownload(name, new Blob([mineToText(items, true)], { type: 'application/json' }));
    note(word('exported', 'Saved to your downloads as “{file}”.', { file: name }));
    redraw('browser');
  }

  /** @param {any} file @returns {Promise<void>} */
  async function importFile(file) {
    if (!file) return;
    const got = await readPresetFile(file, defs, deps.filesConfig);
    if (got.error) {
      const why = {
        notAFile: word('importNotFile', 'That is not a file.'),
        tooBig: word('importTooBig', 'That file is too big to be presets.'),
        broken: word('importBroken', 'That file could not be read: it is not a presets file of this game.'),
        notPresets: word('importNotPresets', 'That file is not a presets file of this game.'),
        newer: word('importNewer', 'That presets file is from a newer play-test. Update the game first.'),
        empty: word('importEmpty', 'That presets file has no sounds in it.'),
      };
      note(/** @type {any} */ (why)[got.error] || why.broken, true);
      redraw('browser');
      return;
    }
    let added = 0;
    let full = 0;
    for (const p of got.presets) {
      if (list.length >= lim.maxCount) { full++; continue; }
      list.push(Object.assign({}, p, { id: newMineId(list), name: freeMineName(list, p.name, p.kind, '', lim.maxNameLength) }));
      added++;
    }
    const why = added ? changed() : '';
    if (why) {
      list.splice(list.length - added, added);
      changed();
      note(whyText(why), true);
      return;
    }
    let text = added === 0 ? word('importNone', 'No sound in that file could be added.') : word('imported', 'Added {n} to My sounds.', { n: added === 1 ? '1 sound' : added + ' sounds' });
    if (got.refused) text += ' ' + word('importRefused', '{n} did not pass the checks and were left out.', { n: got.refused });
    if (full) text += ' ' + word('importFull', '{n} did not fit (My sounds is full).', { n: full });
    note(text, added === 0);
    redraw('browser');
  }

  /**
   * @param {string} type
   * @param {any} a
   * @returns {boolean} true when it was one of these
   */
  function handle(type, a) {
    switch (type) {
      case A.ACTION_MINE_ASK: {
        const t = store.song.tracks[String(a.id || '')] || store.song.tracks[ui.selectedTrack];
        if (!t || (t.kind !== 'synth' && t.kind !== 'sampler')) return true;
        closeOthers();
        ui.mine.ask = { trackId: t.id, name: startName(t) };
        redraw('all');
        return true;
      }
      case A.ACTION_MINE_NAME:
        if (ui.mine.ask) { ui.mine.ask.name = String(a.value || '').slice(0, lim.maxNameLength * 2); redraw('top'); }
        return true;
      case A.ACTION_MINE_SAVE:
        if (ui.mine.ask) save(typeof a.value === 'string' ? a.value : ui.mine.ask.name);
        return true;
      case A.ACTION_MINE_RENAME_START:
        ui.mine.renaming = String(a.id || '');
        ui.mine.confirm = '';
        redraw('browser');
        return true;
      case A.ACTION_MINE_RENAME:
        rename(String(a.id || ''), String(a.value || ''));
        return true;
      case A.ACTION_MINE_DELETE:
        remove(String(a.id || ''), a.sure === '1');
        return true;
      case A.ACTION_MINE_BRING_BACK:
        bringBack();
        return true;
      case A.ACTION_MINE_EXPORT:
        exportOne(String(a.id || ''));
        return true;
      case A.ACTION_MINE_IMPORT:
        importFile(a.file || null);
        return true;
      case A.ACTION_MINE_NOTE_CLOSE:
        ui.mine.note = null;
        ui.mine.gone = null;
        redraw('browser');
        return true;
      default:
        return false;
    }
  }

  /** Reads the list again from storage (the checks; another tab). @returns {void} */
  function reload() {
    const fresh = loadMine(defs, storage, deps.filesConfig);
    list.splice(0, list.length, ...fresh);
    ui.mine.count = list.length;
    ui.mine.version++;
    redraw('browser');
  }

  return { handle, list: () => list, reload };
}
