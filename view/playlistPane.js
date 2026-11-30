// The Playlist pane: the song over time. At the side, the pattern numbers to pick from (with how
// many tracks have notes in each) and a switch to paint every track at once; then a canvas with a
// ruler (bars, the play start, the loop), one row per track, and the pattern blocks placed on the
// bars, each showing its notes and its pattern number. Pointer meaning lives in
// input/surfaces/playlist.js. The playhead is a thin layer, moved without repainting the blocks.

import * as W from './widgets/index.js';
import { createSharpCanvas } from './widgets/canvas.js';
import { tracksWithNotes, slotsUsed, drawNotesPicture } from './patterns.js';
import { STEPS_PER_BAR } from '../song/song.js';
import { ACTION_PATTERN_SELECT, ACTION_PAINT_ALL_TOGGLE, ACTION_LOOP_TOGGLE } from '../input/actions.js';
import { createPresenceLayer } from './presence.js';

/** @typedef {import('../song/song.js').Song} Song */
/** @typedef {import('../song/song.js').Defs} Defs */
/** @typedef {import('../uiState.js').UiState} UiState */
/** @typedef {import('../song/session.js').Session} Session */

/** Pattern numbers always offered, even when unused. */
const MIN_NUMBERS = 8;

/** @returns {number} */
function remPx() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

/**
 * @param {string} cls
 * @param {string} text
 * @param {string} action
 * @param {string} [title]
 * @returns {HTMLButtonElement}
 */
function button(cls, text, action, title) {
  const b = /** @type {HTMLButtonElement} */ (W.el('button', cls, text));
  b.type = 'button';
  b.dataset.action = action;
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
  return b;
}

/**
 * @param {{defs: Defs}} ctx
 */
export function createPlaylistPane(ctx) {
  const pads = ctx.defs.drums.pads.length;
  const loopBtn = button('pill-btn', 'Loop', ACTION_LOOP_TOGGLE, 'Loop the region set on the ruler (drag along the ruler to set it)');
  const hint = W.el('span', 'panel-hint', 'Click a row to paint · drag the ruler to loop');
  const tools = [hint, loopBtn];

  const body = W.el('div', 'playlist');
  const side = W.el('div', 'pl-side');
  const paintAll = button('pill-btn pl-paint-all', 'All tracks', ACTION_PAINT_ALL_TOGGLE, 'Paint the pattern number on every track that has it, in one go');
  const numbers = W.el('div', 'pl-numbers');
  side.append(paintAll, W.el('span', 'bar-caption', 'Patterns'), numbers);
  const area = W.el('div', 'pl-area');
  const head = W.el('div', 'play-marker pl-head');
  head.hidden = true;
  body.append(side, area);

  /** @type {{song: Song, ui: UiState, session: Session}|null} */
  let view = null;
  let headW = 80;
  let rulerH = 18;
  let rowH = 30;
  /** @type {{id: string, x: number, y: number, w: number, h: number, trackId: string}[]} */
  let blocks = [];

  const sharp = createSharpCanvas('pl-canvas', (c, w, h) => draw(c, w, h));
  const others = createPresenceLayer();
  area.append(sharp.canvas, head, others.el);

  /**
   * @param {number} step
   * @returns {number}
   */
  function xOf(step) {
    const pl = /** @type {any} */ (view).ui.playlist;
    return headW + (step - pl.scrollX) * pl.zoomX;
  }

  /**
   * @param {CanvasRenderingContext2D} c
   * @param {number} w
   * @param {number} h
   * @returns {void}
   */
  function draw(c, w, h) {
    blocks = [];
    if (!view) return;
    const { song, ui, session } = view;
    const pl = ui.playlist;
    const font = W.token('--font-ui');
    const lastStep = pl.scrollX + (w - headW) / pl.zoomX;

    // Rows.
    const order = song.trackOrder;
    for (let i = 0; i < order.length; i++) {
      const y = rulerH + (i - pl.scrollY) * rowH;
      if (y + rowH < rulerH || y > h) continue;
      c.fillStyle = i % 2 ? W.token('--bg-inset') : W.token('--display-bg');
      c.fillRect(headW, y, w - headW, rowH);
    }
    // Bars and beats.
    for (let s = Math.floor(pl.scrollX / 4) * 4; s <= lastStep; s += 4) {
      const x = Math.round(xOf(s));
      if (x < headW) continue;
      const bar = s % STEPS_PER_BAR === 0;
      if (!bar && pl.zoomX < 4) continue;
      c.fillStyle = bar ? W.token('--display-grid-strong') : W.token('--display-grid');
      c.fillRect(x, rulerH, 1, h - rulerH);
    }
    // The loop region, faint over the rows.
    const loop = session.loop;
    if (loop.on) {
      const a = Math.max(headW, xOf(loop.startStep));
      const b = xOf(loop.endStep);
      if (b > a) { c.fillStyle = W.token('--loop-wash'); c.fillRect(a, rulerH, b - a, h - rulerH); }
    }

    // Blocks.
    for (const pmt of Object.values(song.placements)) {
      const ti = order.indexOf(pmt.trackId);
      const t = song.tracks[pmt.trackId];
      const pat = song.patterns[pmt.patternId];
      if (ti < 0 || !t || !pat) continue;
      const y = rulerH + (ti - pl.scrollY) * rowH + 2;
      const x = xOf(pmt.startStep);
      const bw = pmt.lengthSteps * pl.zoomX;
      if (x + bw < headW || x > w || y + rowH < rulerH || y > h) continue;
      const color = W.token('--track-' + t.color);
      const bh = rowH - 4;
      c.save();
      c.beginPath();
      c.rect(headW, rulerH, w - headW, h - rulerH);
      c.clip();
      c.fillStyle = W.token('--bg-raised');
      c.fillRect(x, y, bw, bh);
      c.globalAlpha = 0.22;
      c.fillStyle = color;
      c.fillRect(x, y, bw, bh);
      c.globalAlpha = 1;
      // The notes, once per repeat of the pattern inside the block.
      for (let s = 0; s < pmt.lengthSteps; s += pat.lengthSteps) {
        const rw = Math.min(pat.lengthSteps, pmt.lengthSteps - s) * pl.zoomX;
        drawNotesPicture(c, pat, { x: x + s * pl.zoomX + 2, y: y + bh * 0.38, w: rw - 4, h: bh * 0.56 }, Math.min(pat.lengthSteps, pmt.lengthSteps - s), color, t.kind === 'drums', pads);
        if (s > 0) { c.fillStyle = W.token('--block-repeat-line'); c.fillRect(x + s * pl.zoomX, y + 2, 1, bh - 4); }
      }
      c.fillStyle = color;
      c.fillRect(x, y, 3, bh);
      const slot = t.slots.indexOf(pat.id);
      c.fillStyle = W.token('--text-1');
      c.font = '600 ' + Math.round(bh * 0.3) + 'px ' + font;
      c.textBaseline = 'top';
      c.textAlign = 'left';
      c.fillText(slot >= 0 ? String(slot + 1) : pat.name, x + 6, y + 3, Math.max(0, bw - 8));
      if (ui.playlist.sel === pmt.id) {
        c.strokeStyle = W.token('--text-1');
        c.lineWidth = 1.5;
        c.strokeRect(x + 0.75, y + 0.75, bw - 1.5, bh - 1.5);
      }
      c.restore();
      blocks.push({ id: pmt.id, x, y, w: bw, h: bh, trackId: pmt.trackId });
    }

    // Track names at the side.
    c.fillStyle = W.token('--bg-panel');
    c.fillRect(0, rulerH, headW, h - rulerH);
    c.font = '600 ' + Math.round(rowH * 0.36) + 'px ' + font;
    c.textBaseline = 'middle';
    for (let i = 0; i < order.length; i++) {
      const y = rulerH + (i - pl.scrollY) * rowH;
      if (y + rowH < rulerH || y > h) continue;
      const t = song.tracks[order[i]];
      c.fillStyle = W.token('--track-' + t.color);
      c.fillRect(0, y + 3, 3, rowH - 6);
      c.fillStyle = t.mute ? W.token('--text-3') : W.token('--text-1');
      c.textAlign = 'left';
      c.fillText(t.name, 8, y + rowH / 2, headW - 12);
      c.fillStyle = W.token('--line-1');
      c.fillRect(0, y + rowH - 1, headW, 1);
    }

    // Ruler: bar numbers, the loop, the play start.
    c.fillStyle = W.token('--bg-panel-head');
    c.fillRect(0, 0, w, rulerH);
    if (loop.endStep > loop.startStep) {
      const a = Math.max(headW, xOf(loop.startStep));
      const b = xOf(loop.endStep);
      if (b > a) { c.fillStyle = loop.on ? W.token('--accent-dim') : W.token('--line-2'); c.fillRect(a, 2, b - a, rulerH * 0.35); }
    }
    c.fillStyle = W.token('--text-2');
    c.font = '600 ' + Math.round(rulerH * 0.5) + 'px ' + font;
    c.textBaseline = 'bottom';
    const every = pl.zoomX * STEPS_PER_BAR < 28 ? 4 : 1;
    for (let s = Math.ceil(pl.scrollX / STEPS_PER_BAR) * STEPS_PER_BAR; s <= lastStep; s += STEPS_PER_BAR) {
      const x = xOf(s);
      if (x < headW) continue;
      const barNo = s / STEPS_PER_BAR;
      c.fillRect(x, rulerH * 0.55, 1, rulerH * 0.45);
      if (barNo % every === 0) c.fillText(String(barNo + 1), x + 3, rulerH - 1);
    }
    const sx = xOf(session.fromStep);
    if (sx >= headW) {
      c.fillStyle = W.token('--accent');
      c.beginPath();
      c.moveTo(sx, rulerH - 1); c.lineTo(sx - 5, rulerH - 8); c.lineTo(sx + 5, rulerH - 8);
      c.closePath();
      c.fill();
    }
    c.fillStyle = W.token('--line-1');
    c.fillRect(0, rulerH - 1, w, 1);
  }

  /**
   * What is under (x, y).
   * @param {number} x
   * @param {number} y
   * @returns {import('../input/surfaces/playlist.js').PlaylistHit|null}
   */
  function hit(x, y) {
    if (!view) return null;
    const pl = view.ui.playlist;
    const step = Math.max(0, pl.scrollX + (x - headW) / pl.zoomX);
    const base = { step, x, zoomX: pl.zoomX, rowH };
    if (y < rulerH) return x >= headW ? Object.assign(base, { part: /** @type {'ruler'} */ ('ruler') }) : null;
    if (x < headW) return Object.assign(base, { part: /** @type {'none'} */ ('none') });
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        const p = view.song.placements[b.id];
        const end = x >= b.x + b.w - Math.min(8, b.w / 3);
        return Object.assign(base, { part: /** @type {'block'|'blockEnd'} */ (end ? 'blockEnd' : 'block'), placementId: b.id, trackId: b.trackId, origin: { startStep: p.startStep, lengthSteps: p.lengthSteps } });
      }
    }
    const row = Math.floor((y - rulerH) / rowH + pl.scrollY);
    const trackId = view.song.trackOrder[row];
    return Object.assign(base, { part: /** @type {'row'|'none'} */ (trackId ? 'row' : 'none'), trackId });
  }

  /** The pattern number buttons, rebuilt only when they change. */
  let numbersKey = '';
  /**
   * @param {Song} song
   * @param {UiState} ui
   * @returns {void}
   */
  function drawNumbers(song, ui) {
    const count = Math.max(MIN_NUMBERS, slotsUsed(song) + 1, ui.pattern + 1);
    const counts = [];
    for (let i = 0; i < count; i++) counts.push(tracksWithNotes(song, i));
    const key = count + '|' + ui.pattern + '|' + counts.join(',');
    if (key === numbersKey) return;
    numbersKey = key;
    numbers.replaceChildren(...counts.map((n, i) => {
      const b = button('pl-number', '', ACTION_PATTERN_SELECT, 'Pattern ' + (i + 1));
      b.dataset.n = String(i);
      b.append(W.el('span', 'pl-number-name', 'Pattern ' + (i + 1)), W.el('span', 'pl-number-count', n ? String(n) : ''));
      W.setClass(b, 'is-current', i === ui.pattern);
      W.setClass(b, 'is-empty', n === 0);
      return b;
    }));
  }

  return {
    tools,
    el: body,
    surfaces: [{ name: 'playlist', element: sharp.canvas, hit }],
    /**
     * What is under the pointer changed (nothing else did).
     * @param {UiState} ui
     * @returns {void}
     */
    hover(ui) { void ui; },
    /**
     * @param {Song} song
     * @param {UiState} ui
     * @param {Session} session
     * @returns {void}
     */
    update(song, ui, session) {
      const rem = remPx();
      headW = Math.round(6.5 * rem);
      rulerH = Math.round(1.4 * rem);
      rowH = Math.round(2.3 * rem);
      view = { song, ui, session };
      drawNumbers(song, ui);
      W.setClass(paintAll, 'is-on', ui.playlist.paintAll);
      W.setClass(loopBtn, 'is-on', session.loop.on);
      sharp.redraw();
    },
    /**
     * Other players' pointers on the timeline.
     * @param {{id: string, name: string, color: number, step: number, trackId: string}[]} list
     * @returns {void}
     */
    presence(list) {
      if (!view) { others.update([]); return; }
      const pl = view.ui.playlist;
      const order = view.song.trackOrder;
      others.update(list.map((p) => ({ id: p.id, name: p.name, color: p.color, x: xOf(p.step), y: rulerH + (order.indexOf(p.trackId) - pl.scrollY + 0.5) * rowH }))
        .filter((d) => d.x >= headW && d.x <= area.clientWidth && d.y >= rulerH && d.y <= area.clientHeight));
    },
    /**
     * The playhead at a song step (null hides it).
     * @param {number|null} step
     * @returns {void}
     */
    playhead(step) {
      if (step === null || !view) { head.hidden = true; return; }
      const x = xOf(step);
      if (x < headW || x > area.clientWidth) { head.hidden = true; return; }
      head.hidden = false;
      head.style.transform = 'translateX(' + x + 'px)';
    },
  };
}
