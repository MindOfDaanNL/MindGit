'use strict';

// Per-key mutex voor sync-operaties. Voorkomt dat webhook-handlers,
// auto-sync-timers en de global watch tegelijk op dezelfde repository-workspace
// commit/pull/pushen (index.lock-races en verwarde merge-status).

const inFlight = new Set();

/**
 * Voer `fn` uit zolang de lock voor `key` bezet is. Is `key` al in gebruik,
 * dan wordt `fn` niet aangeroepen en wordt `busyResult` teruggegeven.
 * Een lege key geldt altijd als bezet (fail-safe).
 */
async function runExclusive(key, fn, busyResult) {
  if (!key || inFlight.has(key)) return busyResult;
  inFlight.add(key);
  try {
    return await fn();
  } finally {
    inFlight.delete(key);
  }
}

function isInFlight(key) {
  return inFlight.has(key);
}

// Alleen voor tests: resets de complete lock-state.
function __clear() {
  inFlight.clear();
}

module.exports = { runExclusive, isInFlight, __clear };
