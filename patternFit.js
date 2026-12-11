// Item 66: a pattern is as long as what is in it (the FL way). Its length is the end of its last
// note (or of a row's own loop length), rounded up to whole bars, at least one bar. It grows and
// shrinks by itself as notes and hits are added, removed, moved or made longer.
//
// Item 78 (net protocol 12): the length is no longer worked out here and sent as a number. The
// change carries a `patternFit` edit (song/edits.js) for each pattern whose notes move, after the
// note edits in the same batch (one undo takes both back, friends get both at once); every PC works
// the length out when it applies it, on the notes as they are there. So a friend's note added at the
// same moment is never cut off by a length worked out before it arrived. Blocks on the playlist that
// were as long as the pattern (never stretched, never trimmed from the left) follow it, up to the
// next block on their lane; a block the player stretched or trimmed keeps its own length.
//
// What is not fitted: recording (appRecord.js) writes notes inside the pattern's length and never
// changes it; removing an instrument (trackRemove) leaves the length until the next note edit.
//
// Root glue (rule 3): reads the edits, never changes the song; app code sends what it returns.

/** @typedef {import('./song/song.js').Song} Song */
/** @typedef {import('./song/song.js').Edit} Edit */

/** The note ops that change what is in a pattern. */
const NOTE_OPS = new Set(['noteAdd', 'noteRemove', 'noteSet', 'rowSet']);

/**
 * The edits to send along with some edits, so every pattern whose notes they move gets the length of
 * what is in it afterwards (worked out when applied, item 78), and the blocks that followed its old
 * length follow the new one. Empty when no note moves.
 * @param {Song} song
 * @param {Edit[]} edits
 * @returns {Edit[]}
 */
export function fitEdits(song, edits) {
  /** @type {Set<string>} */
  const touched = new Set();
  /** @param {Edit[]} list */
  const walk = (list) => {
    for (const e of list) {
      const ed = /** @type {any} */ (e);
      if (!ed || typeof ed.op !== 'string') continue;
      if (ed.op === 'batch' && Array.isArray(ed.edits)) { walk(ed.edits); continue; }
      if (ed.op === 'patternSet' && ed.key === 'lengthSteps') {
        // A length asked for outright in the same change wins: nothing is fitted for it.
        touched.delete(ed.patternId);
        continue;
      }
      if (!NOTE_OPS.has(ed.op) || typeof ed.patternId !== 'string' || typeof ed.trackId !== 'string') continue;
      // A note's velocity, chance, pan... do not change where it ends: such an edit fits nothing
      // (so an older pattern longer than its notes keeps its length until its notes change).
      const moves = ed.op !== 'noteSet' || (ed.changes && (typeof ed.changes.start === 'number' || typeof ed.changes.length === 'number'));
      if (moves && (song.patterns[ed.patternId] || list.some((x) => /** @type {any} */ (x) && /** @type {any} */ (x).op === 'patternAdd'))) touched.add(ed.patternId);
    }
  };
  walk(edits);
  return Array.from(touched).map((patternId) => /** @type {Edit} */ ({ op: 'patternFit', patternId }));
}
