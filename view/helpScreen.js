// Batch 6 (item 23 F): the shortcut help screen. F1 opens it anywhere (data/keymap.json), and so does
// Song File ▸ Shortcuts…; Escape, the × and a click beside it close it. It lists every keyboard
// shortcut and mouse move, grouped by window, built from the data files only, so it never goes stale:
//   keys     data/keymap.json "shortcuts" (every one), named and placed by its "help.actions"; the PC
//            piano from "piano"
//   mouse    data/hints.json: every hint bar entry with a "how" (the mouse moves), placed by the
//            windows' "hints" in data/keymap.json "help.windows"; the moves of every kind of control
//            (knob, fader...) from data/hints.json "how"; and data/keymap.json "help.mouse", for moves
//            that have no hint bar entry (the mixer's strips)
// The PC piano is drawn as two small keyboards (lower and upper octave): white keys in a row, black
// keys raised between them, each with its PC letter, the note name small on the white keys, C marked
// (Jon: the letters in a line read as nonsense). Built from data/keymap.json "piano" too.
// A search box narrows it (a key, a window or what it does). It only draws from the uiState: the
// search's text is ui.helpQuery (appSongs.js keeps it).
//
// helpSections() is the plain list the screen draws; tools/play-check.html also reads it, to prove
// that every shortcut and every "how" of the hint bar is on the screen.

import * as W from './widgets/index.js';
import { ACTION_CANCEL, ACTION_HELP_SEARCH } from '../input/actions.js';

/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * One line of the help screen.
 * @typedef {Object} HelpRow
 * @property {'key'|'mouse'} kind
 * @property {string[][]} keys    key: each way to press it, as its keys ([['Ctrl', 'Z']]); mouse: []
 * @property {string} name        mouse: what is pointed at; key: ''
 * @property {string} text        key: what it does; mouse: the moves
 * @property {string} source      where it comes from (an action, a hint key, how.<kind>, piano...), for checks
 * @property {{offset: number, label: string}[]} [piano]   a PC piano octave: each key's semitones over the
 *                                PC piano's lowest note and its letter (drawn as a small keyboard)
 */

/**
 * @typedef {Object} HelpSection
 * @property {string} id
 * @property {string} name
 * @property {string} caption
 * @property {HelpRow[]} rows
 */

/**
 * How a key code is written ("KeyZ" is Z, "Digit1" is 1, others from help.keys).
 * @param {string} code
 * @param {Object<string, string>} names
 * @returns {string}
 */
export function keyName(code, names) {
  if (names && typeof names[code] === 'string') return names[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  return code;
}

/**
 * The key's name of a shortcut, as its keys in the order they are held.
 * @param {{code: string, ctrl?: boolean, shift?: boolean, alt?: boolean}} s
 * @param {Object<string, string>} names
 * @returns {string[]}
 */
function comboOf(s, names) {
  const out = [];
  if (s.ctrl) out.push('Ctrl');
  if (s.shift) out.push('Shift');
  if (s.alt) out.push('Alt');
  out.push(keyName(s.code, names));
  return out;
}

/**
 * The key of a shortcut in help.actions: its action, or action:field for one that carries a field.
 * @param {{action: string, fields?: Object<string, any>}} s
 * @returns {string}
 */
export function helpActionKey(s) {
  const f = s.fields || {};
  const vals = Object.keys(f).filter((k) => k !== 'via').map((k) => String(f[k]));
  return vals.length ? s.action + ':' + vals.join(':') : s.action;
}

/**
 * Whether a hint key belongs to a window's list (a key, or the start of keys).
 * @param {string} key
 * @param {string[]} list
 * @returns {boolean}
 */
function inList(key, list) {
  for (const p of list || []) if (key === p || key.startsWith(p)) return true;
  return false;
}

/**
 * Everything the help screen shows, from the key map and the hint file.
 * @param {any} keymap   data/keymap.json
 * @param {any} hints    data/hints.json
 * @returns {{sections: HelpSection[], missing: string[], unplaced: string[]}}
 *   missing: shortcuts' action keys with no line in help.actions; unplaced: hint keys with a "how" that no
 *   window takes, or that have no name to show
 */
export function helpSections(keymap, hints) {
  const help = (keymap && keymap.help) || {};
  const names = help.keys || {};
  const wins = Array.isArray(help.windows) ? help.windows : [];
  /** @type {HelpSection[]} */
  const sections = wins.map((/** @type {any} */ w) => ({ id: w.id, name: w.name, caption: w.caption || '', rows: [] }));
  const byId = new Map(sections.map((s) => [s.id, s]));
  /** @type {string[]} */
  const missing = [];
  /** @type {string[]} */
  const unplaced = [];

  // ---- keys: every shortcut, those of one action together.
  /** @type {Map<string, string[][]>} */
  const combos = new Map();
  for (const s of (keymap && keymap.shortcuts) || []) {
    const k = helpActionKey(s);
    if (!combos.has(k)) combos.set(k, []);
    /** @type {string[][]} */ (combos.get(k)).push(comboOf(s, names));
  }
  const acts = help.actions || {};
  for (const [k, keys] of combos) {
    const a = acts[k];
    if (!a || !byId.has(a.in)) { missing.push(k); continue; }
    for (const id of [a.in].concat(Array.isArray(a.also) ? a.also : [])) {
      const sec = byId.get(id);
      if (sec) sec.rows.push({ kind: 'key', keys, name: '', text: a.text, source: 'action:' + k });
    }
  }

  // ---- the PC piano, in the window that asks for it.
  const piano = keymap && keymap.piano;
  for (const w of wins) {
    if (!w.piano || !piano) continue;
    const sec = /** @type {HelpSection} */ (byId.get(w.id));
    const codes = Object.keys(piano.keys || {});
    const upper = (/** @type {string} */ c) => /^Digit/.test(c) || /^Key[QWERTYUIOP]$/.test(c);
    const label = (/** @type {string} */ c) => (piano.labels && piano.labels[c]) || keyName(c, names);
    // One key per semitone: where two PC keys play the same note, the one written later in "keys" is drawn.
    const octave = (/** @type {string[]} */ list) => {
      /** @type {Map<number, string>} */
      const by = new Map();
      for (const c of list) by.set(piano.keys[c], label(c));
      return [...by.keys()].sort((a, b) => a - b).map((offset) => ({ offset, label: /** @type {string} */ (by.get(offset)) }));
    };
    sec.rows.push({ kind: 'key', keys: [], name: 'Lower octave', text: 'Play notes with the PC keys: the bottom letter row is the white keys, the row above it the black keys', source: 'piano.low', piano: octave(codes.filter((c) => !upper(c))) });
    sec.rows.push({ kind: 'key', keys: [], name: 'Upper octave', text: 'An octave higher: the Q row is the white keys, the number row the black keys', source: 'piano.high', piano: octave(codes.filter(upper)) });
    sec.rows.push({ kind: 'key', keys: (piano.octaveDown || []).map((/** @type {string} */ c) => [keyName(c, names)]), name: '', text: 'PC piano an octave down', source: 'piano.octaveDown' });
    sec.rows.push({ kind: 'key', keys: (piano.octaveUp || []).map((/** @type {string} */ c) => [keyName(c, names)]), name: '', text: 'PC piano an octave up', source: 'piano.octaveUp' });
    if (Array.isArray(piano.sustain) && piano.sustain.length) {
      sec.rows.push({ kind: 'key', keys: piano.sustain.map((/** @type {string} */ c) => [keyName(c, names)]), name: '', text: 'Hold: the sustain pedal', source: 'piano.sustain' });
    }
  }

  // ---- mouse: the moves of every kind of control, then the hint bar's entries, then help.mouse.
  const how = (hints && hints.how) || {};
  const ownNames = help.names || {};
  for (const w of wins) {
    const sec = /** @type {HelpSection} */ (byId.get(w.id));
    for (const kind of w.how || []) {
      if (typeof how[kind] !== 'string') continue;
      sec.rows.push({ kind: 'mouse', keys: [], name: ownNames['how.' + kind] || kind, text: how[kind], source: 'how.' + kind });
    }
  }
  const entries = (hints && hints.hints) || {};
  for (const key of Object.keys(entries)) {
    const e = entries[key];
    if (!e || typeof e !== 'object' || typeof e.how !== 'string' || !e.how) continue;
    const w = wins.find((/** @type {any} */ x) => inList(key, x.hints));
    const name = (typeof e.name === 'string' && e.name) || ownNames[key] || '';
    if (!w || !name) { unplaced.push(key); continue; }
    /** @type {HelpSection} */ (byId.get(w.id)).rows.push({ kind: 'mouse', keys: [], name, text: e.how, source: 'hint:' + key });
  }
  const extra = help.mouse || {};
  for (const id of Object.keys(extra)) {
    const sec = byId.get(id);
    if (!sec) { unplaced.push('mouse:' + id); continue; }
    for (const m of extra[id] || []) sec.rows.push({ kind: 'mouse', keys: [], name: m.name, text: m.how, source: 'mouse:' + id });
  }
  return { sections, missing, unplaced };
}

/**
 * The words a row is found by in the search.
 * @param {HelpSection} sec
 * @param {HelpRow} row
 * @returns {string}
 */
function haystack(sec, row) {
  const keys = row.piano ? 'piano ' + row.piano.map((k) => k.label).join(' ') : row.keys.map((k) => k.join('+')).join(' ');
  return [sec.name, row.name, row.text, keys].join(' ').toLowerCase();
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];

/**
 * One octave of the PC piano as a small keyboard: the white keys in a row, the black keys raised between
 * them, each with its PC letter; the note name small on the white keys, C marked. Sizes are theme values
 * (help-piano-*), so the keyboard never changes size with what is shown.
 * @param {{offset: number, label: string}[]} keys   by semitone over the PC piano's lowest note (a C)
 * @param {number} base   the lowest note's MIDI number (data/keymap.json piano.base), for the note names
 * @returns {HTMLElement}
 */
function pianoOf(keys, base) {
  const box = W.el('div', 'help-piano');
  if (keys.length === 0) return box;
  const by = new Map(keys.map((k) => [k.offset, k.label]));
  let lo = keys[0].offset, hi = keys[keys.length - 1].offset;
  // The drawing starts and ends on white keys.
  while (BLACK[((base + lo) % 12 + 12) % 12]) lo--;
  while (BLACK[((base + hi) % 12 + 12) % 12]) hi++;
  let whites = 0;
  for (let o = lo; o <= hi; o++) {
    const pc = ((base + o) % 12 + 12) % 12;
    const letter = by.get(o) || '';
    if (BLACK[pc]) {
      // Raised on the line between the white keys before and after it.
      const b = W.el('span', 'help-pkey help-pkey-black');
      b.style.setProperty('--at', String(whites));
      b.dataset.offset = String(o);
      b.append(W.el('span', 'help-pkey-letter', letter));
      box.append(b);
    } else {
      const w = W.el('span', 'help-pkey help-pkey-white' + (pc === 0 ? ' is-c' : ''));
      w.style.setProperty('--at', String(whites));
      w.dataset.offset = String(o);
      w.append(W.el('span', 'help-pkey-note', NOTE_NAMES[pc]), W.el('span', 'help-pkey-letter', letter));
      box.append(w);
      whites++;
    }
  }
  box.style.setProperty('--whites', String(whites));
  return box;
}

/**
 * Small key caps for one way of pressing a shortcut.
 * @param {string[]} combo
 * @returns {HTMLElement}
 */
function capsOf(combo) {
  const box = W.el('span', 'help-combo');
  combo.forEach((k, i) => {
    if (i > 0) box.append(W.el('span', 'help-plus', '+'));
    box.append(W.el('kbd', 'help-key', k));
  });
  return box;
}

/**
 * The help screen.
 * @param {{keymap: any, hints: any}} ctx   data/keymap.json and data/hints.json (either may be null)
 * @returns {{el: HTMLElement, update: (ui: UiState) => void}}
 */
export function createHelpScreen(ctx) {
  const el = W.el('div', 'agree-pop help-pop');
  el.hidden = true;
  const backdrop = W.el('div', 'agree-backdrop');
  backdrop.dataset.action = ACTION_CANCEL;
  const card = W.el('div', 'agree-card help-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-label', 'Shortcuts');

  const head = W.el('div', 'help-head');
  const title = W.el('p', 'agree-title help-title', 'Shortcuts');
  const search = /** @type {HTMLInputElement} */ (W.el('input', 'text-field help-search'));
  search.type = 'text';
  search.spellcheck = false;
  search.autocomplete = 'off';
  search.maxLength = 40;
  search.placeholder = 'Search: a key, a window or what it does';
  search.setAttribute('aria-label', 'Search the shortcuts');
  search.dataset.live = ACTION_HELP_SEARCH;
  search.dataset.escape = ACTION_CANCEL;
  const close = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn help-close', '×'));
  close.type = 'button';
  close.dataset.action = ACTION_CANCEL;
  close.setAttribute('aria-label', 'Close');
  head.append(title, search, close);
  const foot = W.el('p', 'help-foot', 'F1 opens this anywhere · Esc closes it · Point at anything: the hint bar at the top left says what it does');
  const body = W.el('div', 'help-body');
  const cols = W.el('div', 'help-cols');
  body.append(cols);
  // "Nothing matches" sits inside the list's box, so the box keeps its size (nothing jumps).
  const none = W.el('p', 'help-none');
  none.hidden = true;
  body.append(none);
  card.append(head, body, foot);
  el.append(backdrop, card);

  const built = helpSections(ctx.keymap, ctx.hints);
  /** @type {{sec: HTMLElement, rows: {el: HTMLElement, text: string, sub: HTMLElement}[]}[]} */
  const shown = [];
  for (const s of built.sections) {
    if (s.rows.length === 0) continue;
    const sec = W.el('section', 'help-sec help-sec-' + s.id);
    sec.dataset.help = s.id;
    const cap = W.el('div', 'help-sec-head');
    cap.append(W.el('span', 'help-sec-name', s.name), W.el('span', 'help-sec-caption', s.caption));
    sec.append(cap);
    /** @type {{el: HTMLElement, text: string, sub: HTMLElement}[]} */
    const rows = [];
    for (const kind of /** @type {('key'|'mouse')[]} */ (['key', 'mouse'])) {
      const list = s.rows.filter((r) => r.kind === kind);
      if (list.length === 0) continue;
      const sub = W.el('p', 'help-sub', kind === 'key' ? 'Keys' : 'Mouse');
      sec.append(sub);
      list.forEach((r, i) => {
        const row = W.el('div', 'help-row help-row-' + kind + (i % 2 === 1 ? ' is-alt' : ''));
        row.dataset.source = r.source;
        if (r.piano) {
          row.classList.add('help-row-piano');
          const head = W.el('span', 'help-piano-head');
          head.append(W.el('span', 'help-name', r.name), W.el('span', 'help-what', r.text));
          row.append(head, pianoOf(r.piano, Number(ctx.keymap && ctx.keymap.piano ? ctx.keymap.piano.base : 48) || 48));
        } else if (kind === 'key') {
          const keys = W.el('span', 'help-keys');
          r.keys.forEach((k, j) => {
            if (j > 0) keys.append(W.el('span', 'help-or', 'or'));
            keys.append(capsOf(k));
          });
          row.append(keys, W.el('span', 'help-what', r.text));
        } else {
          row.append(W.el('span', 'help-name', r.name), W.el('span', 'help-how', r.text));
        }
        sec.append(row);
        rows.push({ el: row, text: haystack(s, r), sub });
      });
    }
    cols.append(sec);
    shown.push({ sec, rows });
  }

  let wasOpen = false;
  let lastQuery = null;
  return {
    el,
    update(ui) {
      const open = ui.menu === /** @type {any} */ ('help');
      el.hidden = !open;
      if (!open) { wasOpen = false; return; }
      const q = String(ui.helpQuery || '').trim().toLowerCase();
      if (!wasOpen) {
        wasOpen = true;
        search.value = ui.helpQuery || '';
        body.scrollTop = 0;
        // The search box has the keyboard at once: typing narrows the list, Escape closes.
        setTimeout(() => { if (!el.hidden) search.focus(); }, 0);
      }
      if (q === lastQuery) return;
      lastQuery = q;
      const words = q.split(/\s+/).filter(Boolean);
      let any = 0;
      for (const s of shown) {
        let n = 0;
        /** @type {Set<HTMLElement>} */
        const subsOn = new Set();
        for (const r of s.rows) {
          const hit = words.every((w) => r.text.includes(w));
          r.el.hidden = !hit;
          if (hit) { n++; subsOn.add(r.sub); }
        }
        // A "Keys" or "Mouse" caption shows only while a line under it does.
        for (const r of s.rows) r.sub.hidden = !subsOn.has(r.sub);
        s.sec.hidden = n === 0;
        any += n;
      }
      none.hidden = any > 0;
      W.setText(none, any > 0 ? '' : 'Nothing matches “' + q + '”.');
    },
  };
}
