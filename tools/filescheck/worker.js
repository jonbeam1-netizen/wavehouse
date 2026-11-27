// Runs the song file checks inside a worker: a hidden tab slows a page's timers down, which would
// upset the autosave timing checks; a worker's timers keep their pace. IndexedDB, Blob and File work here too.

import { runFilesChecks } from './checks.js';

self.onmessage = async () => {
  try {
    await runFilesChecks((r) => self.postMessage({ kind: 'result', result: r }));
    self.postMessage({ kind: 'done' });
  } catch (err) {
    self.postMessage({ kind: 'error', message: err && err.message ? err.message : String(err) });
  }
};
