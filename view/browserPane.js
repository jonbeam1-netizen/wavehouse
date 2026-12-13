// The Browser: a narrow column at the left with the sounds. First "This song's sounds": the sound
// files players loaded into this song (stage 4, view/ownSounds.js: each with its mark when it is not
// on this PC, rename, remove; "Load from my PC…"; a sound file from the PC can be dropped on the
// list). Then our built-in sounds: synth sounds by kind (the same list as the instrument's preset
// list), the drum kits, the sampler presets, and the sounds of the sound bank themselves
// (data/sounds.json: drum hits and one-shots, made by our own engine).
//
// Batch 1: a click plays the sound, short and quiet (appBrowser.js), without loading it; a
// double-click or the small load button beside it loads it onto the selected instrument; a drag
// onto the sequencer places it (app.js soundDrop, view/soundBank.js says what each drop does).
// Every list has a search box: the synth sounds' (shared with the instrument's preset list), the
// drum kits', the sampler presets' and one for all the built-in sounds. The words are in
// data/hints.json ("screen": browser.*). A built-in sound: a click gives it to
// the selected sampler (or the picked pad of the selected kit), else a new sampler; dragged onto a
// sampler's line it is that sampler's sound, onto a kit's pad row that pad plays it, onto empty
// space it is a new sampler. Its id here is "bank:<id>", so it never clashes with a preset's. A
// loaded sound ("file:<id>") does exactly what a built-in sound does.
// Batch 3 (item 22 L): "My sounds", the player's own presets (view/myPresetsList.js), after this
// song's sounds: they act as built-in sounds do ("mine:<id>"), with rename, delete, export, import.
// Item 151: the sections stand in Jon's order (uiState.js BROWSER_SECTIONS: My sounds, Built-in
// sounds, Synth sounds, Sampler presets, Drum kits, This song's sounds) or in the player's own: each
// caption band is also the handle its section is dragged by (input layer: a list item of group
// 'browser', appBrowser.js), kept on this PC; "↺ Order" in the head puts the first order back.

import * as W from './widgets/index.js';
import { createSoundList, createSearchBox } from './soundList.js';
import { BANK } from './soundBank.js';
import { createSongSoundList, takesFile } from './ownSounds.js';
import { ACTION_PANE_TOGGLE, ACTION_BROWSER_FOLD, ACTION_BROWSER_ORDER_RESET, ACTION_BROWSER_KIND } from '../input/actions.js';
import { BROWSER_SECTIONS, browserOrderOf } from '../uiState.js';
import { kindIcon } from './drumIcons.js';
import { createMyPresetsList } from './myPresetsList.js';
import { MINE } from './soundBank.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/** What each group of data/sounds.json is called in the browser. */
const GROUP_NAMES = Object.freeze({ Drums: 'Drum hits', 'One-shots': 'One-shots' });

/**
 * @param {{defs: Defs, screen?: Object<string, any>}} ctx   screen: words of the screens (data/hints.json "screen")
 * @returns {{el: HTMLElement, update: (song: Song, ui: UiState) => void}}
 */
export function createBrowserPane(ctx) {
  const defs = ctx.defs;
  const words = ctx.screen || {};
  /** @param {string} key @param {string} fallback @returns {string} */
  const say = (key, fallback) => (typeof words[key] === 'string' ? words[key] : fallback);
  const root = W.el('aside', 'browser-pane');
  root.setAttribute('aria-label', 'Browser');
  const head = W.el('div', 'pane-head');
  const close = /** @type {HTMLButtonElement} */ (W.el('button', 'icon-btn', '×'));
  close.type = 'button';
  close.dataset.action = ACTION_PANE_TOGGLE;
  close.dataset.id = 'browser';
  close.dataset.hint = 'Hide the browser';
  close.setAttribute('aria-label', 'Hide the browser');
  // Item 151: back to the first order of the sections; shown only once they were dragged elsewhere.
  const reset = /** @type {HTMLButtonElement} */ (W.el('button', 'browser-order-reset', say('browser.orderReset', '↺ Order')));
  reset.type = 'button';
  reset.setAttribute('aria-label', 'Default order');
  reset.dataset.action = ACTION_BROWSER_ORDER_RESET;
  reset.dataset.hint = 'browser.orderReset';
  reset.hidden = true;
  head.append(W.el('span', 'pane-title', 'Browser'), W.el('span', 'topbar-spacer'), reset, close);

  const body = W.el('div', 'browser-body');
  // This song's own loaded sounds (and a sound file from the PC dropped on them goes into the song).
  const ownHead = W.el('p', 'browser-caption', 'This song’s sounds');
  ownHead.dataset.hint = 'Sound files you and your friends loaded into this song. Drop one on a sampler, on a pad row of a kit, or on empty space for a new sampler. Click this caption to open or close the section; drag it up or down to move the section.';
  const own = createSongSoundList({ defs, mode: 'browser' });
  const ownBox = W.el('div', 'browser-own');
  ownBox.append(ownHead, own.el);
  takesFile(ownBox, 'browser-song', 'song', '-1');
  // Item 83: each instrument list's caption starts with the symbol of its kind (as on the sequencer's lines).
  const mine = createMyPresetsList({ words });
  const synthHead = W.el('p', 'browser-caption', 'Synth sounds');
  synthHead.prepend(kindIcon('synth', 'browser-kind-icon'));
  const list = createSoundList({ presets: defs.presets.synth, layout: 'column', preview: true, words, genres: defs.presets.genres });
  const drumsHead = W.el('p', 'browser-caption', 'Drum kits');
  drumsHead.prepend(kindIcon('drums', 'browser-kind-icon'));
  const kits = createSoundList({ presets: defs.presets.drums || [], layout: 'column', kinds: false, preview: true, queryKey: 'kits', words });
  const smpHead = W.el('p', 'browser-caption', 'Sampler presets');
  smpHead.prepend(kindIcon('sampler', 'browser-kind-icon'));
  const samplers = createSoundList({ presets: defs.presets.sampler || [], layout: 'column', kinds: false, preview: true, queryKey: 'samplers', words });
  // The sound bank's own sounds, by group, as presets of the list (their tag is their group).
  const bankHead = W.el('p', 'browser-caption', 'Built-in sounds');
  bankHead.dataset.hint = 'Sounds made by our own drum machine and synth. Drop one on a sampler, on a pad row of a kit, or on empty space for a new sampler. Click this caption to open or close the section; drag it up or down to move the section.';
  /** @type {string[]} */
  const groups = [];
  const all = defs.sounds ? defs.sounds.list : [];
  for (const s of all) if (!groups.includes(s.group)) groups.push(s.group);
  // Item 150: a group whose sounds have a kind (the drum hits) is split under small headings, one
  // per kind, in the order of data/sounds.json "kinds"; a sound with no kind or an unknown one goes
  // under a last heading, Other. Headings with no sounds are left out.
  // Item 144: the drum hits are also the new kits' 254 layered sounds (dataLoader.js). So the list
  // stays short, each kind folds to its heading (a button with an arrow and its count; all folded at
  // first, what the player opens is kept on this PC, ui.drumKindsOpen), and inside a kind the
  // sounds stand under their style (All-round, Trap, ... as data/drumParams.json "styles"), the old
  // hits of data/sounds.json last under "Older sounds". A search opens every kind it finds a sound in.
  const kindList = defs.sounds && defs.sounds.kinds ? defs.sounds.kinds : [];
  const styleList = (defs.drums && defs.drums.styles ? defs.drums.styles : []).filter((x) => x.id !== 'old');
  /** @param {import('../song/song.js').SoundDef} snd @returns {string} its style, '' for the older sounds */
  const styleOf = (snd) => (styleList.some((x) => x.id === snd.style) ? snd.style : '');
  /** @param {string} id @returns {string} */
  const styleName = (id) => { const st = styleList.find((x) => x.id === id); return st ? st.name : say('browser.olderSounds', 'Older sounds'); };
  /**
   * @param {import('../song/song.js').SoundDef[]} items
   * @param {string} g
   * @param {string} [kindName]   a drum hit's kind, found by the search too ("kicks")
   */
  const bankList = (items, g, kindName) => createSoundList({ presets: /** @type {any} */ (items.map((x) => {
    const st = styleOf(x);
    return { id: BANK + x.id, name: x.name, kind: 'bank', tag: kindName || g, params: {}, genre: st, genreName: st ? styleName(st) : '' };
  })), layout: 'column', kinds: false, bank: true, preview: true, queryKey: 'bank', search: false, words });
  /**
   * @typedef {{id: string, head: HTMLButtonElement, mark: HTMLElement, count: HTMLElement, box: HTMLElement,
   *            styles: {cap: HTMLElement, l: ReturnType<typeof createSoundList>}[]}} KindPart
   */
  const banks = groups.map((g) => {
    const cap = W.el('p', 'browser-sub', Object.prototype.hasOwnProperty.call(GROUP_NAMES, g) ? /** @type {any} */ (GROUP_NAMES)[g] : g);
    const items = all.filter((x) => x.group === g);
    /** @type {{l: ReturnType<typeof createSoundList>}[]} */
    const subs = [];
    /** @type {KindPart[]} */
    const kinds = [];
    if (items.some((x) => x.kind)) {
      const known = (/** @type {string} */ k) => kindList.some((x) => x.id === k);
      const heads = [...kindList.map((k) => ({ id: k.id, name: k.name, items: items.filter((x) => x.kind === k.id) })),
        { id: 'other', name: 'Other', items: items.filter((x) => !known(x.kind)) }];
      for (const h of heads) {
        if (!h.items.length) continue;
        const head = /** @type {HTMLButtonElement} */ (W.el('button', 'browser-kind-head'));
        head.type = 'button';
        head.dataset.action = ACTION_BROWSER_KIND;
        head.dataset.id = h.id;
        head.dataset.hint = 'browser.kind|' + h.name;
        const mark = W.el('span', 'browser-kind-mark', '▸');
        const count = W.el('span', 'browser-kind-count');
        head.append(mark, W.el('span', 'browser-kind-name', h.name), count);
        const box = W.el('div', 'browser-kind-box');
        /** @type {{cap: HTMLElement, l: ReturnType<typeof createSoundList>}[]} */
        const styles = [];
        for (const st of [...styleList.map((x) => x.id), '']) {
          const mine = h.items.filter((x) => styleOf(x) === st);
          if (!mine.length) continue;
          const part = { cap: W.el('p', 'browser-style-sub', styleName(st)), l: bankList(mine, g, h.name) };
          box.append(part.cap, part.l.el);
          styles.push(part);
        }
        kinds.push({ id: h.id, head, mark, count, box, styles });
      }
    } else {
      subs.push({ l: bankList(items, g) });
    }
    return { cap, subs, kinds };
  });
  // One search box for all the built-in sounds (both groups), and one line when none matches.
  const bankSearch = createSearchBox('bank', words);
  const bankNone = W.el('p', 'empty-note', say('browser.noMatch', 'No sound with that name here.'));
  bankNone.hidden = true;
  const hint = W.el('p', 'empty-note browser-hint', say('browser.help', 'Click a sound to hear it. Double-click it, or click the arrow beside it, to load it on the selected instrument. Drag it onto an instrument in the sequencer to change its sound, or onto the sequencer’s last line for a new instrument.'));
  // Item 84: each list is a section of its own: a shaded box whose caption is a band with a thin
  // stripe in its kind's colour (theme values browser-sec-*), so the column reads as six blocks.
  ownBox.classList.add('browser-section', 'browser-sec-own');
  mine.el.classList.add('browser-section', 'browser-sec-mine');
  /**
   * @param {string} kind
   * @param {HTMLElement[]} parts
   * @returns {HTMLElement}
   */
  const section = (kind, parts) => {
    const sec = W.el('section', 'browser-section browser-sec-' + kind);
    sec.append(...parts);
    return sec;
  };
  /** @type {HTMLElement[]} */
  const bankParts = [bankHead, bankSearch];
  for (const b of banks) {
    bankParts.push(b.cap);
    for (const k of b.kinds) bankParts.push(k.head, k.box);
    for (const sub of b.subs) bankParts.push(sub.l.el);
  }
  bankParts.push(bankNone);
  /** @type {Object<string, HTMLElement>} */
  const secs = {
    own: ownBox, mine: mine.el, synth: section('synth', [synthHead, list.el]), kits: section('kits', [drumsHead, kits.el]),
    smp: section('smp', [smpHead, samplers.el]), bank: section('bank', bankParts),
  };
  // Item 151: the sections stand in the player's order (ui.browserOrder; update puts them there).
  body.append(...BROWSER_SECTIONS.map((id) => secs[id]), hint);
  let orderKey = BROWSER_SECTIONS.join();
  // Item 94: every section folds to its caption band and opens again on a click on the band (a
  // tab: an arrow ▸ closed, ▾ open). This song's sounds and My sounds start folded; what the
  // player picks is kept on this PC (ui.browserFolded, Settings). Those two show how many sounds
  // they hold beside their name ("My sounds · 3"). The arrow and the count keep their room, so the
  // name never moves.
  const mineHead = /** @type {HTMLElement} */ (mine.el.querySelector('.browser-caption'));
  /** @type {{id: string, sec: HTMLElement, cap: HTMLElement, mark: HTMLElement, count: HTMLElement|null}[]} */
  const folds = [['own', ownBox, ownHead], ['mine', mine.el, mineHead], ['synth', synthHead.parentElement, synthHead],
    ['kits', drumsHead.parentElement, drumsHead], ['smp', smpHead.parentElement, smpHead], ['bank', bankHead.parentElement, bankHead]]
    .map(([id, sec, cap]) => {
      const c = /** @type {HTMLElement} */ (cap);
      c.classList.add('browser-fold-cap');
      c.dataset.action = ACTION_BROWSER_FOLD;
      c.dataset.id = /** @type {string} */ (id);
      if (!c.dataset.hint) c.dataset.hint = 'browser.fold';
      c.setAttribute('role', 'button');
      // Its name for the hint bar (item 97): the words, without the arrow, the count or a short name.
      c.setAttribute('aria-label', (c.textContent || '').trim());
      // The name in a box of its own, cut short with "…" in a very narrow Browser (never pushed out).
      for (const node of [...c.childNodes]) {
        if (node.nodeType === 3 && (node.textContent || '').trim()) node.replaceWith(W.el('span', 'browser-fold-name', node.textContent || ''));
      }
      // Item 97: This song's sounds says a shorter name where its band is too narrow for the whole
      // name and its count (view/workspace.css), so the count never cuts the name short.
      if (id === 'own') {
        const full = c.querySelector('.browser-fold-name');
        if (full) { full.classList.add('browser-fold-full'); full.after(W.el('span', 'browser-fold-name browser-fold-short', 'Song’s sounds')); }
      }
      const mark = W.el('span', 'browser-fold-mark', '▾');
      c.prepend(mark);
      const count = id === 'own' || id === 'mine' ? W.el('span', 'browser-fold-count') : null;
      if (count) c.append(count);
      // Item 151: the band is also the handle the section is dragged by to another place (a drag
      // that moves is never a click, so it does not fold); a grip at its right end says so.
      c.append(W.el('span', 'browser-fold-grip'));
      c.dataset.dragHandle = '1';
      const box = /** @type {HTMLElement} */ (sec);
      box.dataset.dragItem = /** @type {string} */ (id);
      box.dataset.dragGroup = 'browser';
      box.dataset.dragIndex = String(BROWSER_SECTIONS.indexOf(/** @type {string} */ (id)));
      return { id: /** @type {string} */ (id), sec: /** @type {HTMLElement} */ (sec), cap: c, mark, count };
    });
  root.append(head, body);

  return {
    el: root,
    update(song, ui) {
      const t = song.tracks[ui.selectedTrack];
      const patch = t ? ui.patch[t.id] : null;
      list.update(ui, patch && t && t.kind === 'synth' ? patch.id : '');
      kits.update(ui, patch && t && t.kind === 'drums' ? patch.id : '');
      samplers.update(ui, patch && t && t.kind === 'sampler' ? patch.id : '');
      // A sampler's own sound is lit among the built-in sounds.
      const now = t && t.kind === 'sampler' && t.sound && t.sound.kind === 'builtin' ? BANK + t.sound.id : '';
      let any = 0;
      const typed = ui.browserQuery ? ui.browserQuery.bank : '';
      const searching = typed.trim() !== '';
      const kindsOpen = ui.drumKindsOpen || [];
      for (const b of banks) {
        let inGroup = 0;
        for (const sub of b.subs) {
          const n = sub.l.update(ui, now);
          inGroup += n;
          sub.l.el.hidden = n === 0;
        }
        // Item 144: a kind shows its heading (with how many sounds it holds, or the search found);
        // open, its sounds by style. A heading with nothing that matches the search hides too, and
        // so does a style caption with nothing under it, and a group's caption.
        for (const k of b.kinds) {
          let n = 0;
          for (const st of k.styles) {
            const m = st.l.update(ui, now);
            n += m;
            st.cap.hidden = m === 0;
            st.l.el.hidden = m === 0;
          }
          inGroup += n;
          const open = searching || kindsOpen.includes(k.id);
          k.head.hidden = n === 0;
          k.box.hidden = n === 0 || !open;
          W.setText(k.mark, open ? '▾' : '▸');
          W.setText(k.count, '· ' + n);
          k.head.setAttribute('aria-expanded', open ? 'true' : 'false');
          W.setClass(k.head, 'is-open', open);
        }
        any += inGroup;
        b.cap.hidden = inGroup === 0;
      }
      bankNone.hidden = any > 0;
      if (document.activeElement !== bankSearch && bankSearch.value !== typed) bankSearch.value = typed;
      const mineList = /** @type {any} */ (defs).mine || [];
      mine.update(ui, mineList, patch && patch.id.startsWith(MINE) ? patch.id : '');
      own.update(song, ui, { track: 'song', pad: '-1', current: t && t.kind === 'sampler' && t.sound && t.sound.kind === 'file' ? t.sound.id : '' });
      W.setClass(ownBox, 'is-file-over', ui.fileHover === 'browser-song');
      // Item 151: the sections in the player's order, and while one is dragged, where it will land:
      // a bright line in the gap before (or after) the section under the pointer.
      const order = browserOrderOf(ui.browserOrder);
      if (order.join() !== orderKey) {
        orderKey = order.join();
        body.append(...order.map((id) => secs[id]), hint);
        order.forEach((id, i) => { secs[id].dataset.dragIndex = String(i); });
      }
      reset.hidden = orderKey === BROWSER_SECTIONS.join();
      const drag = ui.browserDrag;
      const from = drag ? order.indexOf(drag.id) : -1;
      W.setClass(root, 'is-sec-dragging', !!drag);
      order.forEach((id, i) => {
        W.setClass(secs[id], 'is-dragged', !!drag && drag.id === id);
        W.setClass(secs[id], 'is-drop-before', !!drag && from >= 0 && drag.over === i && i < from);
        W.setClass(secs[id], 'is-drop-after', !!drag && from >= 0 && drag.over === i && i > from);
      });
      const folded = ui.browserFolded || [];
      for (const f of folds) {
        const shut = folded.includes(f.id);
        W.setClass(f.sec, 'is-folded', shut);
        W.setText(f.mark, shut ? '▸' : '▾');
        f.cap.setAttribute('aria-expanded', shut ? 'false' : 'true');
        if (f.count) {
          const n = f.id === 'own' ? (ui.ownSounds ? ui.ownSounds.order.length : 0) : mineList.length;
          W.setText(f.count, n > 0 ? '· ' + n : '');
        }
      }
    },
  };
}
