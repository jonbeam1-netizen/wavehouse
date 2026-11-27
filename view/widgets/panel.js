// A panel (section frame) with a title bar: an optional power switch on the left, the title, and
// room on the right for small tools (a choice, tabs). Switching a section off dims its body.

import { el, setText, setClass } from './dom.js';

/**
 * Builds a panel.
 * @param {{title: string, power?: {el: HTMLElement}, tools?: HTMLElement[], className?: string, tag?: string}} opts
 *        tag: a small note beside the title (for example "A", or a count)
 * @returns {{el: HTMLElement, head: HTMLElement, body: HTMLElement, tools: HTMLElement,
 *            update: (state: {title?: string, on?: boolean}) => void}}
 */
export function createPanel(opts) {
  const root = el('section', 'panel' + (opts.className ? ' ' + opts.className : ''));
  const head = el('header', 'panel-head');
  if (opts.power) head.append(opts.power.el);
  const title = el('h3', 'panel-title', opts.title);
  head.append(title);
  if (opts.tag) head.append(el('span', 'panel-tag', opts.tag));
  const tools = el('div', 'panel-tools');
  if (opts.tools) tools.append(...opts.tools);
  head.append(tools);
  const body = el('div', 'panel-body');
  root.append(head, body);
  return {
    el: root,
    head,
    body,
    tools,
    update(state) {
      if (state.title !== undefined) setText(title, state.title);
      if (state.on !== undefined) setClass(root, 'is-off', !state.on);
    },
  };
}

/**
 * A row or group of controls inside a panel body, with an optional small caption.
 * @param {string} className   'row' | 'grid' | 'stack' plus anything extra
 * @param {HTMLElement[]} children
 * @param {string} [caption]
 * @returns {HTMLElement}
 */
export function group(className, children, caption) {
  const g = el('div', 'group ' + className);
  if (caption) g.append(el('span', 'group-caption', caption));
  g.append(...children);
  return g;
}
