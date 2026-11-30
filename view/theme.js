// The theme: where the look comes from. A theme is a plain object with a flat list of named values
// (data/themes/default.json is the default one). Applying it writes every value on the page as a
// CSS variable called --<name>; the stylesheets use those variables and the canvases read the same
// ones (W.token), so one file changes the whole look. It can be applied again at any time: the
// page follows at once and every canvas is redrawn. view/THEMES.md says how a theme file is
// shaped. No theme picker here: main.js applies the default at start-up and hangs this on
// window.GAME.debug.theme for trying things out.

import { clearTokens } from './widgets/dom.js';
import { redrawAllCanvases } from './widgets/canvas.js';

/**
 * A theme file. `values` is either the documented list (the default theme) or a short map
 * { "accent": "#4cc2b2" } for a theme that only changes a few values.
 * @typedef {Object} Theme
 * @property {string} [id]
 * @property {string} [name]
 * @property {{name: string, value: string, about?: string, group?: string}[] | Object<string, string>} values
 */

/**
 * The values of a theme as name -> value, whichever way the file wrote them. Names are taken with
 * or without the leading "--".
 * @param {Theme|null|undefined} theme
 * @returns {Map<string, string>}
 */
export function themeValues(theme) {
  /** @type {Map<string, string>} */
  const out = new Map();
  const v = theme ? theme.values : null;
  if (!v) return out;
  const entries = Array.isArray(v) ? v.map((e) => [e && e.name, e && e.value]) : Object.entries(v);
  for (const [name, value] of entries) {
    if (typeof name !== 'string' || (typeof value !== 'string' && typeof value !== 'number')) continue;
    out.set(name.replace(/^--/, ''), String(value));
  }
  return out;
}

/**
 * @param {Theme|null} defaultTheme   data/themes/default.json (null when it could not be read:
 *                                    the copy in view/style.css still draws the page)
 * @returns {{
 *   apply: (theme: Theme|null) => {applied: number, unknown: string[]},
 *   set: (name: string, value: string) => void,
 *   reset: () => void,
 *   current: () => {id: string, name: string, values: Object<string, string>},
 *   names: () => {name: string, value: string, about: string, group: string}[],
 *   check: () => {name: string, file: string, stylesheet: string}[],
 *   onChange: (() => void)|null,
 * }}
 */
export function createThemes(defaultTheme) {
  const base = themeValues(defaultTheme);
  const root = document.documentElement;
  /** Names written on the page now. */
  /** @type {Set<string>} */
  let written = new Set();
  /** @type {{id: string, name: string, values: Map<string, string>}} */
  let now = { id: '', name: '', values: new Map() };

  const api = {
    /** Called after every change of theme (main.js redraws the screens). */
    onChange: /** @type {(() => void)|null} */ (null),

    /**
     * Applies a theme: the default's values, with the given theme's values over them. Pass null
     * (or the default itself) for the default look. Values the default does not have are still
     * written (a new value being tried out) and listed in `unknown`, so a misspelt name shows.
     * @param {Theme|null} theme
     * @returns {{applied: number, unknown: string[]}}
     */
    apply(theme) {
      const own = themeValues(theme);
      const all = new Map(base);
      /** @type {string[]} */
      const unknown = [];
      for (const [name, value] of own) {
        if (base.size && !base.has(name)) unknown.push(name);
        all.set(name, value);
      }
      for (const name of written) if (!all.has(name)) root.style.removeProperty('--' + name);
      for (const [name, value] of all) root.style.setProperty('--' + name, value);
      written = new Set(all.keys());
      now = { id: (theme && theme.id) || 'default', name: (theme && theme.name) || 'Default', values: all };
      // The canvases keep the values they read: forget them and draw again.
      clearTokens();
      redrawAllCanvases();
      if (api.onChange) api.onChange();
      return { applied: all.size, unknown };
    },

    /**
     * Changes one value of the theme that is on now (for trying a colour).
     * @param {string} name   with or without "--"
     * @param {string} value
     * @returns {void}
     */
    set(name, value) {
      /** @type {Object<string, string>} */
      const values = {};
      for (const [k, v] of now.values) values[k] = v;
      values[name.replace(/^--/, '')] = String(value);
      api.apply({ id: now.id, name: now.name, values });
    },

    /** Back to the default theme. @returns {void} */
    reset() { api.apply(null); },

    /** @returns {{id: string, name: string, values: Object<string, string>}} the theme that is on now */
    current() {
      /** @type {Object<string, string>} */
      const values = {};
      for (const [k, v] of now.values) values[k] = v;
      return { id: now.id, name: now.name, values };
    },

    /** @returns {{name: string, value: string, about: string, group: string}[]} every value of the default theme, with what it colours */
    names() {
      const list = defaultTheme && Array.isArray(defaultTheme.values) ? defaultTheme.values : [];
      return list.map((e) => ({ name: e.name, value: String(e.value), about: e.about || '', group: e.group || '' }));
    },

    /**
     * Compares the default theme file with the copy of it in view/style.css (the :root block),
     * which is what test pages and the very first frame use. An empty list means they agree.
     * @returns {{name: string, file: string, stylesheet: string}[]}
     */
    check() {
      /** @type {Map<string, string>} */
      const sheet = new Map();
      for (const s of Array.from(document.styleSheets)) {
        let rules;
        try { rules = s.cssRules; } catch (err) { continue; }
        for (const r of Array.from(rules)) {
          if (!(r instanceof CSSStyleRule) || r.selectorText !== ':root') continue;
          for (const prop of Array.from(r.style)) if (prop.startsWith('--')) sheet.set(prop.slice(2), r.style.getPropertyValue(prop));
        }
      }
      const tidy = (/** @type {string} */ v) => v.replace(/\s+/g, ' ').trim();
      /** @type {{name: string, file: string, stylesheet: string}[]} */
      const out = [];
      for (const [name, value] of base) {
        const there = sheet.get(name);
        if (there === undefined || tidy(there) !== tidy(value)) out.push({ name, file: value, stylesheet: there === undefined ? '(missing)' : tidy(there) });
      }
      return out;
    },
  };
  return api;
}
