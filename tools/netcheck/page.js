// The net check page: runs the online play checks on the loopback transport (no network, no sound),
// shows a pass/fail list and the traffic numbers, and puts the same on window.GAME.debug.netCheck.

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
 * Run the checks and show them.
 * @returns {Promise<void>}
 */
async function main() {
  const root = /** @type {HTMLElement} */ (document.getElementById('game'));
  root.textContent = '';
  root.appendChild(el('h1', '', 'Wavehouse: online play checks'));
  const summaryLine = el('p', 'sc-summary', 'Running (about 20 seconds)...');
  root.appendChild(summaryLine);
  const ul = el('ul', 'sc-list', '');
  root.appendChild(ul);

  const raw = await (await fetch(new URL('../../data/net.json', import.meta.url), { cache: 'no-store' })).json();
  // Shorter waits than in the game, so cuts and reconnects happen within a short run.
  const timing = Object.assign({}, raw, {
    keepaliveMs: 200, timeoutMs: 1500, friendAliveMs: 800, helloTimeoutMs: 2000, connectTimeoutMs: 1500,
    reconnectDelayMs: 300, serverRetryMs: 300, checkEveryMs: 400, maxMessageBytes: 3000,
  });

  const w = /** @type {any} */ (window);
  w.GAME = w.GAME || {};
  w.GAME.debug = w.GAME.debug || {};
  /** @type {any[]} */
  const live = [];
  w.GAME.debug.netCheck = { done: false, results: () => live.slice(), summary: { passed: 0, failed: 0 }, traffic: [], extra: [] };

  /**
   * Show one result as it comes.
   * @param {any} r
   * @returns {void}
   */
  const show = (r) => {
    live.push(r);
    const li = el('li', r.pass ? 'sc-pass' : 'sc-fail', (r.pass ? 'PASS  ' : 'FAIL  ') + r.name);
    if (!r.pass && r.detail) li.appendChild(el('div', 'sc-detail', r.detail));
    ul.appendChild(li);
  };
  /** @type {{ results: any[], traffic: Object[], extra: Object[] }} */
  const out = await new Promise((resolve) => {
    // In a worker, so a hidden tab does not slow the timers down (see worker.js).
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.kind === 'result') show(m.result);
      else if (m.kind === 'done') { worker.terminate(); resolve({ results: live.slice(), traffic: m.traffic, extra: m.extra }); }
      else if (m.kind === 'error') { show({ name: 'the checks ran to the end', pass: false, detail: m.message }); worker.terminate(); resolve({ results: live.slice(), traffic: [], extra: [] }); }
    };
    worker.onerror = (e) => { show({ name: 'the check worker started', pass: false, detail: e.message }); resolve({ results: live.slice(), traffic: [], extra: [] }); };
    worker.postMessage({ timing });
  });
  const passed = out.results.filter((r) => r.pass).length;
  const failed = out.results.length - passed;
  summaryLine.className = failed === 0 ? 'sc-summary sc-pass' : 'sc-summary sc-fail';
  summaryLine.textContent = failed === 0 ? 'All ' + passed + ' checks passed.' : failed + ' failed, ' + passed + ' passed.';

  root.appendChild(el('h2', '', 'Traffic (all players\' sends added up; loopback delay 40 ms + up to 40 ms jitter)'));
  for (const t of out.traffic) {
    const a = /** @type {any} */ (t);
    root.appendChild(el('p', 'sc-note', a.what + ': ' + a.messages + ' messages, ' + a.bytes + ' bytes in ' + a.seconds +
      ' s (burst and settle) = ' + a.messagesPerSec + ' messages/s, ' + a.bytesPerSec + ' bytes/s. By type: ' +
      Object.keys(a.byType).map((k) => k + ' ' + a.byType[k].count + ' / ' + a.byType[k].bytes + ' B').join(', ')));
  }
  for (const x of out.extra) root.appendChild(el('p', 'sc-note', JSON.stringify(x)));

  Object.assign(w.GAME.debug.netCheck, { done: true, summary: { passed, failed }, traffic: out.traffic, extra: out.extra });
}

main();
