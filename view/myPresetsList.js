// Batch 3 (item 22 L): "My sounds" in the Browser, the player's own presets kept on this PC
// (myPresets.js keeps them, appMine.js does the work). Each line: the symbol of its kind (item 83),
// its name; a click hears it, a double-click or its arrow loads it, a drag places it, exactly as a
// built-in sound. Beside it: rename, save to a file, delete (asks first: "Delete" / "Keep"). Above
// the list: its search box, "Save all to a file" and "Import…" (a file picker). Under it a note
// says what the last save, import or delete did, with "Bring back" after a delete.
// It only draws from the uiState and defs.mine; every button carries an action for the input layer.
// The words are in data/hints.json ("screen": mine.*; the hint bar's lines: hints mine.*).

import * as W from './widgets/index.js';
import { createSearchBox } from './soundList.js';
import { kindIcon, iconSvg } from './drumIcons.js';
import { MINE } from './soundBank.js';
import {
  ACTION_SOUND_PREVIEW, ACTION_PRESET_LOAD, ACTION_MINE_RENAME_START, ACTION_MINE_RENAME, ACTION_MINE_DELETE,
  ACTION_MINE_BRING_BACK, ACTION_MINE_EXPORT, ACTION_MINE_IMPORT, ACTION_MINE_NOTE_CLOSE,
} from '../input/actions.js';

/** @typedef {import('../uiState.js').UiState} UiState */
/** @typedef {import('../myPresets.js').MyPreset} MyPreset */

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @param {string} hint
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action, hint) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', cls, text));
  b.type = 'button';
  b.dataset.action = action;
  b.dataset.hint = hint;
  return b;
}

/**
 * @param {{words?: Object<string, any>}} ctx   data/hints.json "screen"
 * @returns {{el: HTMLElement, update: (ui: UiState, list: MyPreset[], currentId: string) => void}}
 *          currentId: "mine:<id>" of the selected instrument's sound, '' for none
 */
export function createMyPresetsList(ctx) {
  const words = ctx.words || {};
  /** @param {string} key @param {string} fallback @returns {string} */
  const say = (key, fallback) => (typeof words['mine.' + key] === 'string' ? words['mine.' + key] : fallback);
  const root = W.el('div', 'browser-mine');
  const caption = W.el('p', 'browser-caption', say('caption', 'My sounds'));
  caption.dataset.hint = 'mine.caption';
  const head = W.el('div', 'mine-head');
  const all = button('pill-btn mine-all', say('exportAll', 'Save all to a file'), ACTION_MINE_EXPORT, 'mine.exportAll');
  all.dataset.id = '';
  // "Import…": a label around a hidden file picker, so a click opens the PC's file chooser and the
  // input layer reports the file (data-file).
  const imp = /** @type {HTMLLabelElement} */ (W.el('label', 'pill-btn mine-import'));
  const impInput = /** @type {HTMLInputElement} */ (W.el('input', 'file-input'));
  impInput.type = 'file';
  impInput.accept = '.json,application/json';
  impInput.dataset.file = ACTION_MINE_IMPORT;
  imp.append(W.el('span', 'file-btn-text', say('import', 'Import…')), impInput);
  imp.dataset.hint = 'mine.import';
  head.append(all, imp);
  const search = createSearchBox('mine', words);
  const items = W.el('div', 'sound-items mine-items');
  const empty = W.el('p', 'empty-note mine-empty', say('empty', 'Nothing here yet. In an instrument’s preset bar (or its ⋯ menu in the sequencer), “Save preset” keeps its sound here, on this PC.'));
  const none = W.el('p', 'empty-note', typeof words['browser.noMatch'] === 'string' ? words['browser.noMatch'] : 'No sound with that name here.');
  // The note: what the last save, import or delete did ("Bring back" after a delete).
  const noteEl = W.el('div', 'own-note mine-note');
  const noteText = W.el('span', 'own-note-text');
  const back = button('pill-btn mine-back', say('bringBack', 'Bring back'), ACTION_MINE_BRING_BACK, 'mine.bringBack');
  const close = button('icon-btn own-note-close', '×', ACTION_MINE_NOTE_CLOSE, 'mine.noteClose');
  close.setAttribute('aria-label', say('noteClose', 'Close this note'));
  noteEl.append(noteText, back, close);
  noteEl.hidden = true;
  root.append(caption, head, search, noteEl, items, empty, none);

  let key = '';
  /** @type {Map<string, {cell: HTMLElement, item: HTMLElement, name: string}>} */
  let rows = new Map();

  /**
   * One line of the list.
   * @param {MyPreset} p
   * @param {UiState} ui
   * @returns {{cell: HTMLElement, item: HTMLElement}}
   */
  function line(p, ui) {
    const id = MINE + p.id;
    const cell = W.el('div', 'sound-cell mine-cell');
    const b = /** @type {HTMLButtonElement} */ (W.el('button', 'sound-item mine-item'));
    b.type = 'button';
    b.dataset.id = id;
    b.dataset.sound = id;
    b.dataset.action = ACTION_SOUND_PREVIEW;
    b.dataset.dblaction = ACTION_PRESET_LOAD;
    b.dataset.hint = 'mine.sound|' + p.name;
    b.append(kindIcon(p.kind, 'mine-kind'), W.el('span', 'sound-name', p.name), W.el('span', 'sound-tag', p.tag || (p.kind === 'sampler' ? 'sampler' : '')));
    /** @type {HTMLElement[]} */
    const tools = [];
    if (ui.mine.confirm === p.id) {
      // Delete waits for a yes: the line says so, with "Delete" and "Keep".
      cell.classList.add('is-confirm');
      const ask = W.el('span', 'mine-ask', say('deleteAsk', 'Delete for good?'));
      const yes = button('pill-btn mine-yes', say('delete', 'Delete'), ACTION_MINE_DELETE, 'mine.deleteYes|' + p.name);
      yes.dataset.id = p.id;
      yes.dataset.sure = '1';
      const keep = button('pill-btn mine-keep', say('keep', 'Keep'), ACTION_MINE_DELETE, 'mine.keep');
      keep.dataset.id = '';
      tools.push(ask, yes, keep);
    } else if (ui.mine.renaming === p.id) {
      const box = /** @type {HTMLInputElement} */ (W.el('input', 'text-field own-rename mine-rename'));
      box.type = 'text';
      box.maxLength = 40;
      box.value = p.name;
      box.defaultValue = p.name;
      box.dataset.change = ACTION_MINE_RENAME;
      box.dataset.id = p.id;
      box.setAttribute('aria-label', say('renameField', 'New name'));
      tools.push(box);
      queueMicrotask(() => { box.focus(); box.select(); });
    } else {
      const load = button('sound-load', '', ACTION_PRESET_LOAD, 'mine.load|' + p.name);
      load.dataset.id = id;
      load.setAttribute('aria-label', say('load', 'Load') + ' ' + p.name);
      load.append(iconSvg('load', 'sound-load-icon'));
      const ren = button('icon-btn mine-ren', '✎', ACTION_MINE_RENAME_START, 'mine.rename|' + p.name);
      ren.dataset.id = p.id;
      ren.setAttribute('aria-label', say('rename', 'Rename') + ' ' + p.name);
      const exp = button('icon-btn mine-exp', '', ACTION_MINE_EXPORT, 'mine.export|' + p.name);
      exp.dataset.id = p.id;
      exp.setAttribute('aria-label', say('export', 'Save to a file') + ' ' + p.name);
      exp.append(iconSvg('coming', 'mine-exp-icon'));
      const rm = button('icon-btn mine-rm', '×', ACTION_MINE_DELETE, 'mine.delete|' + p.name);
      rm.dataset.id = p.id;
      rm.setAttribute('aria-label', say('deleteLabel', 'Delete') + ' ' + p.name);
      // The tools lie over the line's right end and show while the pointer is on the line (or one of
      // them has the keys), so the name has the whole line and nothing moves when they show.
      const box = W.el('span', 'mine-tools');
      box.append(load, ren, exp, rm);
      tools.push(box);
    }
    if (ui.mine.confirm === p.id || ui.mine.renaming === p.id) {
      // The name stays readable above the question or the field.
      cell.classList.add('is-busy');
    }
    cell.append(b, ...tools);
    return { cell, item: b };
  }

  return {
    el: root,
    update(ui, list, currentId) {
      const m = ui.mine;
      const k = JSON.stringify([m.version, list.length, m.renaming, m.confirm]);
      if (k !== key) {
        key = k;
        rows = new Map();
        items.replaceChildren(...list.map((p) => {
          const r = line(p, ui);
          rows.set(p.id, { cell: r.cell, item: r.item, name: p.name.toLowerCase() });
          return r.cell;
        }));
      }
      const typed = ui.browserQuery ? ui.browserQuery.mine || '' : '';
      if (document.activeElement !== search && search.value !== typed) search.value = typed;
      const q = typed.trim().toLowerCase();
      let shown = 0;
      for (const [id, r] of rows) {
        const show = !q || r.name.includes(q);
        r.cell.hidden = !show;
        // Item 84: every second line that shows is a touch lighter.
        W.setClass(r.cell, 'is-alt', show && shown % 2 === 1);
        if (show) shown++;
        W.setClass(r.item, 'is-current', MINE + id === currentId);
        W.setClass(r.item, 'is-previewing', ui.previewId === MINE + id);
        W.setClass(r.item, 'is-dragged', !!ui.soundDrag && ui.soundDrag.sound === MINE + id);
      }
      empty.hidden = list.length > 0;
      search.hidden = list.length === 0;
      all.disabled = list.length === 0;
      none.hidden = list.length === 0 || shown > 0;
      noteEl.hidden = !m.note;
      W.setClass(noteEl, 'is-error', !!m.note && m.note.error);
      W.setText(noteText, m.note ? m.note.text : '');
      back.hidden = !m.gone;
    },
  };
}
