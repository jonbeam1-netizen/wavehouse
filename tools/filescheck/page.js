// The song file check page: runs tools/filescheck/checks.js in a worker, shows pass/fail, and puts the
// same on window.GAME.debug.filesCheck. No sound. Uses its own database, deleted at the end.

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

/** @returns {void} */
function main() {
  const root = /** @type {HTMLElement} */ (document.getElementById('game'));
  root.textContent = '';
  root.appendChild(el('h1', '', 'Wavehouse: song file checks'));
  const summaryLine = el('p', 'sc-summary', 'Running...');
  root.appendChild(summaryLine);
  const ul = el('ul', 'sc-list', '');
  root.appendChild(ul);

  /** @type {any[]} */
  const results = [];
  const w = /** @type {any} */ (window);
  w.GAME = w.GAME || {};
  w.GAME.debug = w.GAME.debug || {};
  w.GAME.debug.filesCheck = { done: false, results: () => results.slice(), summary: { passed: 0, failed: 0 } };

  /** @param {any} r */
  const show = (r) => {
    results.push(r);
    const li = el('li', r.pass ? 'sc-pass' : 'sc-fail', (r.pass ? 'PASS  ' : 'FAIL  ') + r.name);
    if (!r.pass && r.detail) li.appendChild(el('div', 'sc-detail', r.detail));
    ul.appendChild(li);
  };
  const finish = () => {
    const passed = results.filter((r) => r.pass).length;
    const failed = results.length - passed;
    summaryLine.className = failed === 0 ? 'sc-summary sc-pass' : 'sc-summary sc-fail';
    summaryLine.textContent = failed === 0 ? 'All ' + passed + ' checks passed.' : failed + ' failed, ' + passed + ' passed.';
    Object.assign(w.GAME.debug.filesCheck, { done: true, summary: { passed, failed } });
  };

  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (ev) => {
    const m = ev.data;
    if (m.kind === 'result') show(m.result);
    else if (m.kind === 'done') { worker.terminate(); finish(); }
    else if (m.kind === 'error') { show({ name: 'the checks ran to the end', pass: false, detail: m.message }); worker.terminate(); finish(); }
  };
  worker.onerror = (e) => { show({ name: 'the check worker started', pass: false, detail: e.message }); finish(); };
  worker.postMessage({});
}

main();
