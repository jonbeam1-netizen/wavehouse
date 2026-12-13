// The hint bar (item 59): one box at the top left of the screen, in the top bar under the name and
// play-test number, like the hint bar of the well-known pattern-based programs. For whatever is under
// the pointer it says, on two lines:
//   line 1   its name, its value now (if it has one) and, dimmer, the main mouse moves
//   line 2   one plain sentence on what it does
// With nothing under the pointer it says a short idle line. While a knob or fader is dragged it
// follows that control and its value.
//
// Where the words come from (all text lives in data/hints.json, rule 6):
//   - The input layer says what the pointer is over (input/pointer.js hoverControl, the action
//     controlHover; appSynth.js keeps it as ui.synthUi.hover): a control (scope and param), a
//     modulation source handle, an element's data-hint, a button's data-action (+ data-group,
//     data-id), and the data-hint of the nearest element round a button that has none.
//   - A control: its full name and value come from view/synth/paramInfo.js (the same answer the
//     control menu gives); its sentence from data/hints.json "params" by a key such as
//     "synth.osc#.level" (digits become #), else the param's own hint in its data file. Controls
//     paramInfo does not know (tempo, your speaker volume, a window's zoom, a choice in a tool row)
//     are read from the control on screen (its name and shown value) and "ui.<scope>.<param>".
//   - data-hint: a key of "hints" ("seq.grid"), or "key|subject" (the subject, e.g. a song's or a
//     track's own name, is shown as the name), or plain words (shown as they are).
//   - A button: "hints" keys made from its action: "action:group:id", "action:id", "action:group",
//     "action" (the first that exists).
//   - A canvas (the step grid, the piano roll, the playlist, the Automation window) says more by
//     what part of it is under the pointer ("roll.grid" + ".noteEnd").
// The box keeps one size whatever it says (rule: nothing shifts): it grows only with the window,
// between two theme values, and long words are cut with "…".
//
// It reads the song, the uiState and the DOM it is in. It never listens to a device.

import * as W from './widgets/index.js';
import { paramInfo, sourceName } from './synth/paramInfo.js';
import { paramTitle } from './synth/layout.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */

/**
 * What the bar says.
 * @typedef {Object} Hint
 * @property {string} name
 * @property {string} value
 * @property {string} how
 * @property {string} text
 * @property {boolean} idle
 */

/**
 * The hints file (data/hints.json).
 * @typedef {Object} HintsFile
 * @property {{name?: string, text: string}} idle
 * @property {Object<string, string>} how       the mouse moves of each kind of control
 * @property {Object<string, string>} words     small words the bar puts together ("On", "Moved by")
 * @property {Object<string, any>} hints        element and button hints: {name, text, how} or a sentence
 * @property {Object<string, string>} params    sentences for controls, by key
 */

/**
 * A depth as text, e.g. "+35%".
 * @param {number} amount
 * @returns {string}
 */
function depthText(amount) {
  const p = Math.round(amount * 100);
  return amount === 0 ? 'off' : (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + '%';
}

/**
 * A route's depth as text, or "off" when the route is switched off (batch 5a; its depth is kept).
 * @param {{amount: number, on?: boolean}} m
 * @returns {string}
 */
function routeText(m) {
  return m.on === false ? 'off' : depthText(m.amount);
}

/**
 * @param {any} raw   data/hints.json as read (or null when it could not be read)
 * @returns {HintsFile}
 */
function normalise(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const obj = (/** @type {any} */ x) => (x && typeof x === 'object' ? x : {});
  return {
    idle: r.idle && typeof r.idle.text === 'string' ? r.idle : { text: '' },
    how: obj(r.how),
    words: obj(r.words),
    hints: obj(r.hints),
    params: obj(r.params),
  };
}

/** The longest name the bar shows for a thing named by its own words (item 97). */
const NAME_MAX = 40;

/**
 * A thing's own words, short enough for the bar's name: cut at the last whole word that fits, with
 * "…" (item 97: they were cut in the middle of a word at 40 letters).
 * @param {string} text
 * @returns {string}
 */
export function shortName(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= NAME_MAX) return t;
  const cut = t.slice(0, NAME_MAX);
  const space = t[NAME_MAX] === ' ' ? NAME_MAX : cut.lastIndexOf(' ');
  const head = space >= NAME_MAX / 2 ? cut.slice(0, space) : cut.slice(0, NAME_MAX - 1);
  return head.replace(/[\s,.;:·\-–(]+$/, '') + '…';
}

/**
 * The name the bar gives a thing from the words it has on screen (its aria-label or text): a
 * sentence that starts with a title ("Menu for Init: piano roll, …") gives that title; else the
 * words, cut at a whole word (item 97).
 * @param {string} label
 * @returns {string}
 */
export function labelName(label) {
  const t = String(label || '').replace(/\s+/g, ' ').trim();
  const colon = t.indexOf(': ');
  if (t.length > NAME_MAX && colon >= 2 && colon <= NAME_MAX) return t.slice(0, colon);
  return shortName(t);
}

/**
 * The key a control's sentence is kept under in data/hints.json "params".
 * @param {Song} song
 * @param {Defs} defs
 * @param {string} scope
 * @param {string} param
 * @param {import('./synth/paramInfo.js').ParamInfo|null} info
 * @returns {string[]} keys, most particular first
 */
export function paramKeys(song, defs, scope, param, info) {
  const gen = (/** @type {string} */ s) => s.replace(/\d+/g, '#');
  if (!info) {
    // Controls paramInfo does not know: by scope kind ("route:2:3" is a route's amount).
    const kind = scope.split(':')[0];
    return ['ui.' + kind + '.' + param, 'ui.' + kind];
  }
  switch (info.kind) {
    case 'synth': return ['synth.' + param, 'synth.' + gen(param)];
    case 'sampler': return ['sampler.' + param];
    case 'drums': {
      const dot = param.indexOf('.');
      const rel = dot >= 0 && !param.startsWith('kit.') ? param.slice(dot + 1) : param;
      return ['drums.' + rel];
    }
    case 'mod': return ['mod.depth'];
    case 'modcurve': return ['mod.curve'];
    case 'mix': {
      if (scope.startsWith('track:')) return ['track.' + param];
      return [(scope === 'mix:0' ? 'master.' : 'mix.') + param, 'mix.' + param];
    }
    case 'fx':
    case 'slot': {
      const type = fxTypeOf(song, scope);
      return [(param === 'slotMix' ? 'slot.' : 'fx.' + type + '.') + param, 'fx.' + param];
    }
    default: return [];
  }
}

/**
 * The type of the effect a 'fx:<chain>:<fxId>' or 'slot:<fxId>' scope points at ('' if gone).
 * @param {Song} song
 * @param {string} scope
 * @returns {string}
 */
function fxTypeOf(song, scope) {
  const fxId = scope.startsWith('slot:') ? scope.slice(5) : scope.slice(scope.indexOf(':', 3) + 1);
  if (scope.startsWith('slot:')) {
    for (const mt of song.mixer) for (const f of mt.slots) if (f && f.id === fxId) return f.type;
    return '';
  }
  const chain = scope.slice(3, scope.indexOf(':', 3));
  const t = song.tracks[chain];
  const fx = t ? t.effects.find((f) => f.id === fxId) : null;
  return fx ? fx.type : '';
}

/**
 * @param {{defs: Defs, hints: any}} ctx
 */
export function createHintBar(ctx) {
  const defs = ctx.defs;
  const H = normalise(ctx.hints);

  const el = W.el('div', 'hint-bar');
  el.setAttribute('role', 'status');
  const top = W.el('div', 'hint-bar-top');
  const name = W.el('span', 'hint-bar-name');
  const value = W.el('span', 'hint-bar-value');
  const how = W.el('span', 'hint-bar-how');
  top.append(name, value, how);
  const text = W.el('div', 'hint-bar-text');
  el.append(top, text);

  /**
   * A hints entry by key: {name, text, how} (a plain string is the sentence).
   * @param {string} key
   * @returns {{name: string, text: string, how: string}|null}
   */
  function entry(key) {
    if (!key || !Object.prototype.hasOwnProperty.call(H.hints, key)) return null;
    const e = H.hints[key];
    if (typeof e === 'string') return { name: '', text: e, how: '' };
    if (!e || typeof e !== 'object') return null;
    return { name: String(e.name || ''), text: String(e.text || ''), how: String(e.how || '') };
  }

  /**
   * What a data-hint says: a key, "key|subject", or plain words.
   * @param {string} hint
   * @returns {{name: string, text: string, how: string}|null}
   */
  function fromHint(hint) {
    if (!hint) return null;
    const bar = hint.indexOf('|');
    const key = bar >= 0 ? hint.slice(0, bar) : hint;
    const e = entry(key);
    const subject = bar >= 0 ? hint.slice(bar + 1) : '';
    if (e) return subject ? Object.assign({}, e, { name: subject }) : e;
    if (bar >= 0) return { name: subject, text: '', how: '' };
    // Not a key: words of their own (a sentence made from what is on screen). A key looks like
    // "seq.grid" or "paneToggle:mixer"; one plain word ("Colour") is words too.
    if (!(/\s/.test(hint) || !/[.:]/.test(hint))) return null;
    // Item 97: words on several lines whose first line is short (a mixer strip's "Mixer track 1"):
    // that line is the name, the rest what it does.
    const nl = hint.indexOf('\n');
    if (nl > 0 && nl <= NAME_MAX && hint.slice(nl + 1).trim()) return { name: hint.slice(0, nl).trim(), text: hint.slice(nl + 1), how: '' };
    return { name: '', text: hint, how: '' };
  }

  /**
   * A button's hint, by its action.
   * @param {string} action
   * @param {string} group
   * @param {string} id
   * @returns {{name: string, text: string, how: string}|null}
   */
  function fromAction(action, group, id) {
    if (!action) return null;
    const keys = [];
    if (group && id) keys.push(action + ':' + group + ':' + id);
    if (id) keys.push(action + ':' + id);
    if (group) keys.push(action + ':' + group);
    keys.push(action);
    for (const k of keys) {
      const e = entry(k);
      if (e) return e;
    }
    return null;
  }

  /**
   * The control on screen with that scope and param (the first one; in the given window when it
   * has one there).
   * @param {string} scope
   * @param {string} param
   * @param {string} win
   * @returns {HTMLElement|null}
   */
  function findControl(scope, param, win) {
    const sel = '[data-control][data-scope="' + CSS.escape(scope) + '"][data-param="' + CSS.escape(param) + '"]';
    const box = win ? document.querySelector('[data-win="' + CSS.escape(win) + '"]') : null;
    const found = (box && box.querySelector(sel)) || document.querySelector(sel);
    return found instanceof HTMLElement ? found : null;
  }

  /**
   * The name and value a control shows on screen.
   * @param {HTMLElement|null} c
   * @returns {{name: string, value: string, control: string}}
   */
  function onScreen(c) {
    if (!c) return { name: '', value: '', control: '' };
    const labelled = c.getAttribute('aria-label') ? c : c.querySelector('[aria-label]');
    const n = labelled ? labelled.getAttribute('aria-label') || '' : '';
    const control = c.dataset.control || '';
    let v = c.getAttribute('aria-valuetext') || '';
    if (!v && control === 'toggle') v = c.getAttribute('aria-pressed') === 'true' ? (H.words.on || 'On') : (H.words.off || 'Off');
    if (!v && control === 'choice') { const t = c.querySelector('.choice-name-text'); v = t ? t.textContent || '' : ''; }
    if (!v && control === 'number') {
      const input = c.querySelector('input');
      const unit = c.querySelector('.numbox-unit, .number-unit');
      v = input instanceof HTMLInputElement ? input.value + (unit && unit.textContent ? ' ' + unit.textContent : '') : '';
    }
    return { name: n, value: v, control };
  }

  /**
   * The routes on a synth param, e.g. "LFO 1 +35%, Env 2 −10%".
   * @param {import('../song/song.js').Track} t
   * @param {string} param
   * @returns {string}
   */
  function routesOn(t, param) {
    return t.mods.filter((m) => m.target === param).map((m) => sourceName(defs, m.source) + ' ' + routeText(m)).join(', ');
  }

  /**
   * What the bar says about a control.
   * @param {Song} song
   * @param {UiState} ui
   * @param {{scope: string, param: string}} target
   * @param {string} hint   the control's own data-hint, if any
   * @param {string} win
   * @returns {Hint}
   */
  function aboutControl(song, ui, target, hint, win) {
    // A control with no scope of its own (the synth's volume in an instrument window's bar) is the
    // window's track's.
    const shownAs = target;
    if (!target.scope) {
      const slot = win && ui.win && ui.win.inst && ui.win.inst.slots ? ui.win.inst.slots[win] : null;
      const tid = slot && slot.trackId ? slot.trackId : ui.selectedTrack || '';
      if (tid) target = { scope: tid, param: target.param };
    }
    const info = paramInfo(song, defs, target.scope, target.param);
    const c = findControl(shownAs.scope, shownAs.param, win);
    const seen = onScreen(c);
    let n = '';
    let v = '';
    if (info) {
      n = info.name;
      // What the control itself shows is the truest value (a fader in dB, a drum's own name for a knob).
      v = info.kind === 'mod' ? depthText(info.value) : seen.value || W.formatValue(info.value, info.def);
      // A drum knob named after what it does on this drum ("Drop" on a kick's Tone knob).
      if (info.kind === 'drums' && seen.name && seen.name !== info.def.name) n = n.replace(new RegExp(info.def.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), seen.name);
    } else {
      n = seen.name || target.param;
      v = seen.value;
    }
    const own = fromHint(hint);
    let sentence = own && own.text ? own.text : '';
    if (!sentence) for (const k of paramKeys(song, defs, target.scope, target.param, info)) {
      if (typeof H.params[k] === 'string') { sentence = H.params[k]; break; }
    }
    if (!sentence && info && info.def.hint) sentence = info.def.hint;
    if (info && info.kind === 'synth' && info.track) {
      const r = routesOn(info.track, info.def.id);
      if (r) sentence = (H.words.movedBy || 'Moved by') + ' ' + r + (sentence ? ' · ' + sentence : '');
    }
    const kind = seen.control || (info ? (info.def.kind === 'number' ? 'knob' : info.def.kind) : '');
    const scopeKind = target.scope.split(':')[0];
    // A control's own hint may name its own mouse moves (item 87: the tempo's two drag zones).
    const moves = (own && own.how) || H.how[scopeKind + '.' + kind] || H.how[kind] || '';
    return { name: n, value: v, how: moves, text: sentence, idle: false };
  }

  /**
   * A canvas says more by the part of it under the pointer.
   * @param {string} key
   * @param {Song} song
   * @param {UiState} ui
   * @returns {string}
   */
  function canvasPart(key, song, ui) {
    /** @type {any} */
    let hv = null;
    if (key === 'roll.grid') hv = ui.roll.hover;
    else if (key === 'pl.grid') hv = ui.playlist.hover;
    else if (key === 'auto.grid') hv = ui.auto.hover;
    else if (key === 'seq.grid') return ui.seqHover ? key + '.' + (/** @type {any} */ (ui.seqHover).strip || 'cell') : '';
    else if (key === 'wave.marks') return ui.waveHover ? key + '.' + ui.waveHover.part : '';
    if (!hv || !hv.part) return '';
    // A block of an automation clip is not a pattern's.
    const placed = hv.placementId || hv.id || '';
    // Item 95: the Playback, Slice and Paint tools say what a press does with them on the lanes.
    if (key === 'pl.grid' && (hv.part === 'row' || hv.part.startsWith('block'))) {
      const tool = ui.playlist.tool;
      if (tool === 'play') return key + '.playTool';
      if (tool === 'slice') return key + '.sliceTool';
      if (tool === 'paint' && hv.part === 'row') return key + '.paintTool';
    }
    if (key === 'pl.grid' &&(hv.part === 'block' || hv.part === 'blockStart' || hv.part === 'blockEnd') && placed) {
      const p = song.placements[placed];
      // Song format 15: with the Mute tool a block says what a click does; a muted block says so.
      if (p && ui.playlist.tool === 'mute') return key + '.muteTool';
      if (p && p.muted === true) return key + '.muted';
      if (p && song.autos && song.autos[p.patternId]) return key + '.auto';
    }
    return key + '.' + hv.part;
  }

  /**
   * What the bar says now.
   * @param {Song} song
   * @param {UiState} ui
   * @param {any} [over]   what to say it about instead of what the pointer is over (the check pages)
   * @returns {Hint}
   */
  function resolve(song, ui, over) {
    const su = ui.synthUi;
    const h = over !== undefined ? over : su ? su.hover : null;
    // A control being moved, else a mark of a sampler's wave, else what the pointer is over.
    const active = over === undefined && ui.activeKey ? ui.activeKey.split('|') : null;
    if (active && active.length === 2) return aboutControl(song, ui, { scope: active[0], param: active[1] }, h && h.target && h.target.scope === active[0] && h.target.param === active[1] ? h.hint : '', h ? h.win || '' : '');
    const wh = over === undefined ? ui.waveHover : null;
    if (wh && wh.param) return aboutControl(song, ui, { scope: wh.trackId, param: wh.param }, '', h ? h.win || '' : '');
    if (h && h.target) return aboutControl(song, ui, h.target, h.hint, h.win || '');
    if (h && h.source) {
      const t = ui.selectedTrack ? song.tracks[ui.selectedTrack] : null;
      const moved = t && t.kind === 'synth' ? t.mods.filter((m) => m.source === h.source) : [];
      const list = moved.map((m) => { const d = defs.synth.byId[m.target]; return (d ? paramTitle(d) : m.target) + ' ' + routeText(m); }).join(', ');
      const e = entry('mod.source') || { name: '', text: '', how: '' };
      return {
        name: sourceName(defs, h.source), value: '', how: e.how,
        text: moved.length ? (H.words.moves || 'Moves') + ' ' + list : e.text, idle: false,
      };
    }
    if (h) {
      // Most particular first: a key in data-hint (a canvas by the part under the pointer), then
      // the button's action, then words of its own, then the words of what is round it.
      let e = null;
      const own = h.hint || '';
      const bar = own.indexOf('|');
      const key = bar >= 0 ? own.slice(0, bar) : own;
      if (key && entry(key)) {
        const part = canvasPart(key, song, ui);
        e = (part && entry(part)) || entry(key);
        if (e && bar >= 0) e = Object.assign({}, e, { name: own.slice(bar + 1) });
      }
      if (!e) e = fromAction(h.action, h.group, h.id);
      if (!e && own) e = fromHint(own);
      if (!e && h.around) e = fromHint(h.around);
      if (e) {
        // Words that name nothing take the name the thing has on screen.
        const label = labelName(/** @type {any} */ (h).label || '');
        return { name: e.name || label, value: '', how: e.how, text: e.text, idle: false };
      }
    }
    return { name: H.idle.name || '', value: '', how: '', text: H.idle.text, idle: true };
  }

  /**
   * What the input layer would say about an element (input/pointer.js hoverControl, the same rules),
   * for the check pages and GAME.debug.hints.audit: the bar's answer for every control on screen.
   * @param {Element} node
   * @returns {any}
   */
  function hoverOf(node) {
    const ctl = node.closest('[data-control][data-param]');
    const e = ctl || node.closest('[data-mod-source], [data-hint], [data-action]');
    if (!(e instanceof HTMLElement || e instanceof SVGElement)) return null;
    const d = e.dataset;
    const near = !d.hint && e.parentElement ? e.parentElement.closest('[data-hint]') : null;
    const win = e.closest('[data-win]');
    return {
      target: d.control && d.param ? { scope: d.scope || '', param: d.param } : null,
      source: d.modSource || '', hint: d.hint || '', action: d.action || '', id: d.id || '', group: d.group || '',
      around: near instanceof HTMLElement || near instanceof SVGElement ? near.dataset.hint || '' : '',
      label: String(e.getAttribute('aria-label') || (e.textContent || '').trim()).replace(/\s+/g, ' ').slice(0, 120),
      win: win instanceof HTMLElement ? win.dataset.win || '' : '',
    };
  }

  /**
   * Every control, button and hinted element on screen, with what the bar says about it; those it
   * says nothing about first (GAME.debug.hints.audit()).
   * @param {Song} song
   * @param {UiState} ui
   * @param {Element} [root]
   * @returns {{key: string, name: string, value: string, text: string, el: Element}[]}
   */
  function audit(song, ui, root) {
    const box = root || document.body;
    /** @type {Map<string, {key: string, name: string, value: string, text: string, el: Element}>} */
    const seen = new Map();
    for (const node of box.querySelectorAll('button, input, select, canvas, [data-action], [data-control], [data-hint], [data-mod-source], [role="slider"], [role="tab"]')) {
      if (!(node instanceof HTMLElement || node instanceof SVGElement)) continue;
      const r = node.getBoundingClientRect();
      if (!r.width || !r.height || node.closest('[hidden]')) continue;
      const hv = hoverOf(node);
      if (!hv) { seen.set('nothing:' + node.className, { key: 'nothing', name: String(node.className), value: '', text: '', el: node }); continue; }
      const t = hv.target;
      const key = t ? t.scope.replace(/[-\w]*\d[-\w]*/g, '#') + '|' + t.param : (hv.hint ? 'hint:' + hv.hint.split('|')[0] : hv.action ? 'action:' + hv.action + ':' + hv.group + ':' + hv.id : 'source:' + hv.source);
      if (seen.has(key)) continue;
      const said = resolve(song, ui, hv);
      seen.set(key, { key, name: said.name, value: said.value, text: said.idle ? '' : said.text, el: node });
    }
    return [...seen.values()].sort((a, b) => (a.text ? 1 : 0) - (b.text ? 1 : 0));
  }

  /** @type {Hint|null} */
  let shown = null;

  return {
    el,
    resolve,
    hoverOf,
    audit,
    /** The hints file as read (for the check pages and GAME.debug). */
    file: H,
    entry,
    fromAction,
    fromHint,
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @returns {void}
     */
    update(song, ui) {
      const s = resolve(song, ui);
      if (shown && s.name === shown.name && s.value === shown.value && s.how === shown.how && s.text === shown.text && s.idle === shown.idle) return;
      shown = s;
      W.setText(name, s.name);
      W.setText(value, s.value);
      W.setText(how, s.how);
      W.setText(text, s.text);
      W.setClass(el, 'is-idle', s.idle);
    },
  };
}
