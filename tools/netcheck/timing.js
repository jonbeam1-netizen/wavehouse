// The timing numbers the net checks run with: data/net.json with shorter waits, so cuts and reconnects
// happen within a short run. One place, used by the check page and the soak page (many runs).

/**
 * @param {Object} raw  data/net.json
 * @returns {Object}
 */
export function netCheckTiming(raw) {
  return Object.assign({}, raw, {
    keepaliveMs: 200, timeoutMs: 1500, friendAliveMs: 800, helloTimeoutMs: 2000, connectTimeoutMs: 1500,
    reconnectDelayMs: 300, serverRetryMs: 300, checkEveryMs: 400, maxMessageBytes: 3000,
    takeoverDelayMs: 100, takeoverStepMs: 1500, takeoverRetryMs: 200, codeBusyRetryMs: 300,
  });
}
