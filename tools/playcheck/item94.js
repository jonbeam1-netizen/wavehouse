// Item 94, the Browser's sections fold to their caption band and open again, driven with real
// presses on the caption bands through the input layer:
//   - a new player starts with "This song's sounds" and "My sounds" folded (their caption only, an
//     arrow ▸) and the other sections open (▾)
//   - a press on a folded caption opens its section, a second press folds it again; the same for a
//     section that starts open (Synth sounds)
//   - the caption band itself does not move or change size, and its arrow keeps its place
//   - what the player picked is kept in the settings save on this PC (browserFolded), never in the
//     song: the song is unchanged
//   - "My sounds" shows how many sounds it holds after its name ("· 3"), nothing when empty
// It does not prove how anything looks.

import { defaultSettings } from '../../save.js';
import { SAVE_VERSION } from '../../version.js';

const IDS = ['own', 'mine', 'synth', 'kits', 'smp', 'bank'];
/** @type {Object<string, string>} the section of each id */
const SEC = { own: '.browser-sec-own', mine: '.browser-sec-mine', synth: '.browser-sec-synth', kits: '.browser-sec-kits', smp: '.browser-sec-smp', bank: '.browser-sec-bank' };

/**
 * @param {any} win      the game's window
 * @param {any} d        its GAME.debug
 * @param {{check: (name: string, pass: boolean, detail?: string) => void,
 *          shown: (d: any) => Promise<boolean>, press: (win: any, el: Element) => void}} t
 * @returns {Promise<void>}
 */
export async function checkItem94(win, d, t) {
  const { check, shown, press } = t;
  const doc = win.document;
  const P = 'item 94: ';
  const SET_KEY = 'wavehouse.v' + SAVE_VERSION;
  const keptSet = win.localStorage.getItem(SET_KEY);
  const keptFolded = d.ui().browserFolded.slice();
  const wasOpen = d.ui().browserOpen;
  try {
    await run();
  } catch (err) {
    check(P + 'the checks ran to the end', false, String(err && /** @type {any} */ (err).stack ? /** @type {any} */ (err).stack : err).slice(0, 400));
  }
  // Put back the player's own folds and settings, through the same action.
  for (const id of IDS) if (d.ui().browserFolded.includes(id) !== keptFolded.includes(id)) d.act('browserFold', { id });
  if (keptSet === null) win.localStorage.removeItem(SET_KEY); else win.localStorage.setItem(SET_KEY, keptSet);
  if (!wasOpen && d.ui().browserOpen) d.act('paneToggle', { id: 'browser' });
  await shown(d);

  /** @returns {Promise<void>} */
  async function run() {
    for (const w of d.windows.list()) if (w.shown) d.windows.hide(w.id);
    d.act('cancel');
    if (!d.ui().browserOpen) d.act('paneToggle', { id: 'browser' });
    await shown(d);
    const def = defaultSettings().browserFolded;
    check(P + 'a new player starts with This song\'s sounds and My sounds folded, the rest open', JSON.stringify(def) === '["own","mine"]', JSON.stringify(def));

    /** @param {string} id @returns {HTMLElement} */
    const sec = (id) => /** @type {HTMLElement} */ (doc.querySelector('.browser-pane ' + SEC[id]));
    /** @param {string} id @returns {HTMLElement} */
    const cap = (id) => /** @type {HTMLElement} */ (sec(id).querySelector(':scope > .browser-caption'));
    /** @param {string} id @returns {boolean} only the caption shows */
    const foldedOnScreen = (id) => [...sec(id).children].every((c) => (c === cap(id)) === (c.getClientRects().length > 0));
    /** @param {string} id @returns {string} */
    const arrow = (id) => (cap(id).querySelector('.browser-fold-mark') || { textContent: '' }).textContent || '';
    const saved = () => { try { return JSON.parse(win.localStorage.getItem(SET_KEY) || '{}').browserFolded; } catch (e) { return null; } };
    /** A press on a caption band, as a hand does it. @param {string} id */
    const tap = async (id) => { cap(id).scrollIntoView({ block: 'nearest' }); press(win, cap(id)); await shown(d); };
    /** @param {Element} e @returns {number[]} */
    const box = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left * 2) / 2, Math.round(r.top * 2) / 2, Math.round(r.width * 2) / 2, Math.round(r.height * 2) / 2]; };

    // Every caption band is a button for the input layer.
    const capsOk = IDS.every((id) => sec(id) && cap(id) && cap(id).dataset.action === 'browserFold' && cap(id).dataset.id === id);
    check(P + 'each of the six Browser sections has a caption band that folds it', capsOk, IDS.filter((id) => !(sec(id) && cap(id) && cap(id).dataset.action === 'browserFold')).join(','));
    if (!capsOk) return;

    // The defaults, set by presses where the state differs (a player of an earlier visit).
    for (const id of IDS) {
      const shouldFold = def.includes(id);
      if (d.ui().browserFolded.includes(id) !== shouldFold) await tap(id);
    }
    const songBefore = JSON.stringify(d.song());
    const startOk = foldedOnScreen('own') && foldedOnScreen('mine') && arrow('own') === '▸' && arrow('mine') === '▸'
      && cap('mine').getAttribute('aria-expanded') === 'false'
      && ['synth', 'kits', 'smp', 'bank'].every((id) => !foldedOnScreen(id) && arrow(id) === '▾');
    check(P + 'folded: This song\'s sounds and My sounds show their caption only, with ▸; the other sections are open, with ▾', startOk,
      JSON.stringify(IDS.map((id) => id + ':' + arrow(id) + (foldedOnScreen(id) ? 'F' : 'O'))));

    // The count on My sounds.
    const n = d.mine.list().length;
    const countText = ((cap('mine').querySelector('.browser-fold-count') || { textContent: '?' }).textContent || '').trim();
    check(P + 'My sounds\' caption shows how many sounds it holds (nothing when it holds none)', countText === (n > 0 ? '· ' + n : ''), JSON.stringify({ n, countText }));

    // Open My sounds with a press: its list shows, the band stays where it was.
    const body = doc.querySelector('.browser-pane .browser-body');
    if (body) body.scrollTop = 0;
    const capBox0 = box(cap('mine'));
    const markBox0 = box(/** @type {Element} */ (cap('mine').querySelector('.browser-fold-mark')));
    // Item 151 moved This song's sounds to the bottom: the captions checked are those above My sounds in the order on show.
    const above = d.ui().browserOrder.slice(0, d.ui().browserOrder.indexOf('mine'));
    const aboveBox0 = JSON.stringify(above.map((id) => box(cap(id))));
    await tap('mine');
    const opened = !foldedOnScreen('mine') && arrow('mine') === '▾' && cap('mine').getAttribute('aria-expanded') === 'true'
      && !!sec('mine').querySelector('.mine-all') && sec('mine').querySelector('.mine-all').getClientRects().length > 0;
    const s1 = saved();
    check(P + 'a press on My sounds\' caption opens it (▾, "Save all to a file" shows) and that is kept on this PC', opened && Array.isArray(s1) && !s1.includes('mine') && s1.includes('own'),
      JSON.stringify({ opened, arrow: arrow('mine'), saved: s1 }));
    const capBox1 = box(cap('mine'));
    const markBox1 = box(/** @type {Element} */ (cap('mine').querySelector('.browser-fold-mark')));
    check(P + 'the caption band and its arrow do not move or change size when the section opens (nor the caption above it)',
      JSON.stringify(capBox0) === JSON.stringify(capBox1) && JSON.stringify(markBox0) === JSON.stringify(markBox1) && aboveBox0 === JSON.stringify(above.map((id) => box(cap(id)))),
      JSON.stringify({ capBox0, capBox1, markBox0, markBox1 }));

    // A second press folds it again.
    await tap('mine');
    const s2 = saved();
    check(P + 'a second press folds My sounds again (caption only, ▸), kept on this PC', foldedOnScreen('mine') && arrow('mine') === '▸' && Array.isArray(s2) && s2.includes('mine'),
      JSON.stringify({ arrow: arrow('mine'), saved: s2 }));

    // This song's sounds opens too: its "Load from my PC…" button shows.
    await tap('own');
    const load = sec('own').querySelector('.own-load');
    check(P + 'a press on This song\'s sounds\' caption opens it ("Load from my PC…" shows)', !foldedOnScreen('own') && !!load && load.getClientRects().length > 0, arrow('own'));
    await tap('own');

    // A section that starts open folds and opens the same way.
    const synthBox0 = box(cap('synth'));
    await tap('synth');
    const synthFolded = foldedOnScreen('synth') && arrow('synth') === '▸' && (saved() || []).includes('synth');
    const synthBox1 = box(cap('synth'));
    await tap('synth');
    const synthOpen = !foldedOnScreen('synth') && arrow('synth') === '▾' && !(saved() || []).includes('synth');
    check(P + 'Synth sounds folds with a press and opens with the next, its band the same size',
      synthFolded && synthOpen && synthBox0[2] === synthBox1[2] && synthBox0[3] === synthBox1[3], JSON.stringify({ synthFolded, synthOpen, synthBox0, synthBox1 }));

    check(P + 'folding and opening never changes the song', JSON.stringify(d.song()) === songBefore);
    check(P + 'the speakers stay silent (muted)', d.outputPeakNow() === 0, String(d.outputPeakNow()));
  }
}
