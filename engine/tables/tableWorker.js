// The table worker: builds wavetables from their recipes on a thread of its own, so neither the
// page (screens) nor the sound thread ever waits for it (build rule 5). The finished numbers are
// handed back without copying (transfer).
import { buildTable } from './builder.js';
import { MSG_BUILD_TABLE, MSG_TABLE_BUILT } from '../messages.js';

/**
 * @param {MessageEvent} event  { type, job, recipe, sizes }
 * @returns {void}
 */
self.onmessage = (event) => {
  const msg = event.data;
  if (!msg || msg.type !== MSG_BUILD_TABLE) return;
  try {
    const table = buildTable(msg.recipe, msg.sizes);
    /** @type {any} */ (self).postMessage({ type: MSG_TABLE_BUILT, job: msg.job, table }, [table.data.buffer]);
  } catch (err) {
    /** @type {any} */ (self).postMessage({ type: MSG_TABLE_BUILT, job: msg.job, table: null, error: String(err) });
  }
};
