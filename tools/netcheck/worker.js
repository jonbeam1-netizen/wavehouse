// Runs the online play checks inside a worker. A page in a hidden or background tab has its timers
// slowed down by the browser (to about once a second), which would make keepalives and delays
// misfire; a worker's timers keep their pace. Nothing here touches the DOM.

import { runNetChecks } from './checks.js';

self.onmessage = async (ev) => {
  const timing = ev.data && ev.data.timing;
  try {
    const out = await runNetChecks(timing, (r) => self.postMessage({ kind: 'result', result: r }));
    self.postMessage({ kind: 'done', traffic: out.traffic, extra: out.extra });
  } catch (err) {
    self.postMessage({ kind: 'error', message: err && err.message ? err.message : String(err) });
  }
};
