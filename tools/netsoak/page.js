// The net soak page: runs the online play checks (tools/netcheck/worker.js) many times, one run after
// another, and lists every check that failed with its detail. For failures that show only now and then.
// ?runs=30  how many runs (1..200)
// ?load=2   that many busy workers beside the checks (0..4), to see the checks hold on a busy PC
// The result is also on window.GAME.debug.netSoak.

import { netCheckTiming } from '../netcheck/timing.js';

/**
 * A new element with a class and text.
 * @param {string} tag
 * @param {string} className
 * @param {string} text
 * @returns {HTMLElement}
 */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * A whole number from the address, kept inside a range.
 * @param {string} name
 * @param {number} fallback
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function numberParam(name, fallback, min, max) {
  const n = parseInt(new URLSearchParams(location.search).get(name) || '', 10);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

/**
 * Start a worker that keeps one core busy about 80% of the time, until it is terminated.
 * @returns {Worker}
 */
function busyWorker() {
  const code = 'let x = 0; function spin() { const end = performance.now() + 40; while (performance.now() < end) x += Math.sqrt(x + 1); setTimeout(spin, 10); } spin();';
  return new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
}

/**
 * One run of all the checks in a fresh worker.
 * @param {Object} timing
 * @returns {Promise<{ results: any[], error: string }>}
 */
function oneRun(timing) {
  return new Promise((resolve) => {
    /** @type {any[]} */
    const results = [];
    const worker = new Worker(new URL('../netcheck/worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.kind === 'result') results.push(m.result);
      else if (m.kind === 'done') { worker.terminate(); resolve({ results, error: '' }); }
      else if (m.kind === 'error') { worker.terminate(); resolve({ results, error: m.message }); }
    };
    worker.onerror = (e) => { worker.terminate(); resolve({ results, error: 'worker: ' + e.message }); };
    worker.postMessage({ timing });
  });
}

/**
 * Run the checks many times and show what failed.
 * @returns {Promise<void>}
 */
async function main() {
  const runs = numberParam('runs', 30, 1, 200);
  const load = numberParam('load', 0, 0, 4);
  const root = /** @type {HTMLElement} */ (document.getElementById('game'));
  root.textContent = '';
  root.appendChild(el('h1', '', 'Wavehouse: online play checks, ' + runs + ' runs' + (load > 0 ? ', with ' + load + ' busy workers' : '')));
  const summaryLine = el('p', 'sc-summary', 'Running...');
  root.appendChild(summaryLine);
  const ul = el('ul', 'sc-list', '');
  root.appendChild(ul);

  const raw = await (await fetch(new URL('../../data/net.json', import.meta.url), { cache: 'no-store' })).json();
  const timing = netCheckTiming(raw);

  const w = /** @type {any} */ (window);
  w.GAME = w.GAME || {};
  w.GAME.debug = w.GAME.debug || {};
  /** @type {{ run: number, name: string, detail: string }[]} */
  const failures = [];
  const state = { done: false, runs, load, finished: 0, cleanRuns: 0, checksPerRun: 0, failures };
  w.GAME.debug.netSoak = state;

  const busy = [];
  for (let i = 0; i < load; i++) busy.push(busyWorker());
  for (let run = 1; run <= runs; run++) {
    const out = await oneRun(timing);
    const bad = out.results.filter((r) => !r.pass).map((r) => ({ run, name: r.name, detail: r.detail }));
    if (out.error !== '') bad.push({ run, name: 'the checks ran to the end', detail: out.error });
    state.finished = run;
    state.checksPerRun = out.results.length;
    if (bad.length === 0) state.cleanRuns += 1;
    for (const b of bad) {
      failures.push(b);
      const li = el('li', 'sc-fail', 'FAIL  run ' + b.run + ': ' + b.name);
      li.appendChild(el('div', 'sc-detail', b.detail));
      ul.appendChild(li);
    }
    summaryLine.textContent = 'Run ' + run + ' of ' + runs + ': ' + state.cleanRuns + ' clean, ' + (run - state.cleanRuns) + ' with a failure (' + out.results.length + ' checks a run).';
  }
  for (const b of busy) b.terminate();
  const allClean = state.cleanRuns === runs;
  summaryLine.className = allClean ? 'sc-summary sc-pass' : 'sc-summary sc-fail';
  summaryLine.textContent = (allClean ? 'All ' + runs + ' runs clean' : (runs - state.cleanRuns) + ' of ' + runs + ' runs had a failure') +
    ' (' + state.checksPerRun + ' checks a run).';
  state.done = true;
}

main();
