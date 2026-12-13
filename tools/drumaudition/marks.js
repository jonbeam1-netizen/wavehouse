// Jon's marks on the audition page: Keep / Redo / none and a note per row, kept in the browser
// under one entry (wavehouse.audition.v1, one plain object; the page's own, apart from the game's).
// A mark remembers the sound's revision: when a builder redoes the sound, the mark shows as
// "changed since your mark" and counts as unmarked. Of Jon's own sample only the file NAME is kept.

/** The storage entry. A check run uses its own entry so Jon's marks are never touched. */
export const STORE_KEY = 'wavehouse.audition.v1';
export const CHECK_KEY = 'wavehouse.audition.check';

/**
 * @typedef {Object} Mark
 * @property {''|'keep'|'redo'} mark
 * @property {string} note
 * @property {number} rev       the sound's revision when marked
 * @property {string} sample    the name of Jon's sample file for this row ('' = none); never its sound
 * @property {string} kit       for the copied text
 * @property {string} pad
 * @property {string} sound
 */

export class Marks {
  /** @param {string} key  the storage entry */
  constructor(key) {
    this.key = key;
    /** @type {Object<string, Mark>} */
    this.all = {};
    this.load();
  }

  /** @returns {void} */
  load() {
    try {
      const raw = localStorage.getItem(this.key);
      const o = raw ? JSON.parse(raw) : null;
      this.all = o && o.marks && typeof o.marks === 'object' ? o.marks : {};
    } catch (err) {
      this.all = {};
    }
  }

  /** @returns {void} */
  save() {
    try {
      localStorage.setItem(this.key, JSON.stringify({ v: 1, saved: new Date().toISOString(), marks: this.all }));
    } catch (err) { /* full or blocked: the marks stay on the page until it closes */ }
  }

  /**
   * @param {{key: string, rev: number}} row
   * @returns {{mark: ''|'keep'|'redo', note: string, sample: string, stale: boolean, was: string}}
   *   stale: marked at an older revision (counts as unmarked; was = that old mark)
   */
  get(row) {
    const m = this.all[row.key];
    if (!m) return { mark: '', note: '', sample: '', stale: false, was: '' };
    const stale = !!m.mark && m.rev !== row.rev;
    return { mark: stale ? '' : m.mark, note: m.note || '', sample: m.sample || '', stale, was: stale ? m.mark + ' at r' + m.rev : '' };
  }

  /**
   * @param {{key: string, rev: number, kitName: string, padName: string, sound: string}} row
   * @param {{mark?: ''|'keep'|'redo', note?: string, sample?: string}} change
   * @returns {void}
   */
  set(row, change) {
    const old = this.all[row.key];
    /** @type {Mark} */
    const m = old ? Object.assign({}, old) : { mark: '', note: '', rev: row.rev, sample: '', kit: '', pad: '', sound: '' };
    if (change.mark !== undefined) { m.mark = change.mark; m.rev = row.rev; }
    if (change.note !== undefined) m.note = String(change.note).slice(0, 500);
    if (change.sample !== undefined) m.sample = String(change.sample).slice(0, 200);
    m.kit = row.kitName;
    m.pad = row.padName;
    m.sound = row.sound;
    if (!m.mark && !m.note && !m.sample) delete this.all[row.key];
    else this.all[row.key] = m;
    this.save();
  }

  /**
   * The marks as plain text, one line per row with a mark, a note or a sample name, in page order.
   * e.g. "REDO  Long Boom / Snare / snare-crack r2 : too thin"
   * @param {{key: string, rev: number, kitName: string, padName: string, sound: string}[]} rows
   * @param {number} round
   * @returns {string}
   */
  text(rows, round) {
    const lines = ['Wavehouse drum marks, round ' + round + ', ' + new Date().toISOString().slice(0, 10)];
    let keep = 0;
    let redo = 0;
    for (const row of rows) {
      const g = this.get(row);
      if (!g.mark && !g.note && !g.sample) continue;
      if (g.mark === 'keep') keep++;
      if (g.mark === 'redo') redo++;
      let line = (g.mark === 'keep' ? 'KEEP' : g.mark === 'redo' ? 'REDO' : 'NOTE').padEnd(6) + row.kitName + ' / ' + row.padName + ' / ' + row.sound + ' r' + row.rev;
      if (g.note) line += ' : ' + g.note.replace(/\s+/g, ' ').trim();
      if (g.stale) line += ' (my ' + g.was + ' is for an older version)';
      if (g.sample) line += ' (my sample: ' + g.sample + ')';
      lines.push(line);
    }
    lines.splice(1, 0, keep + ' keep, ' + redo + ' redo, ' + (rows.length - keep - redo) + ' not marked');
    return lines.join('\n');
  }
}
