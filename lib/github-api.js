'use strict';

const https = require('https');
const crypto = require('crypto');

const GITHUB_API = 'https://api.github.com';
// Timeout zodat een hangende GitHub-API-call een request nooit blokkeert.
const GITHUB_API_TIMEOUT_MS = parseInt(process.env.GITHUB_API_TIMEOUT_MS || '15000', 10);

// --- Rate-limit-bewaking -----------------------------------------------------
// Primary: GET /rate_limit telt niet mee in de limiet zelf, maar we cachen 60s
// zodat elke dashboard-bezoek niet direct weer naar GitHub gaat.
const PRIMARY_RATE_TTL_MS = 60000;
const primaryRateCache = new Map(); // tokenHash -> { data, time }

// Secondary: een "content creation"/abuse-block is NIET vooraf op te vragen.
// We detecteren het wanneer een write een 403 met rate-limit-melding geeft en
// cacheen dat tot retry-after verstreken is, zodat het dashboard het kan tonen.
const secondaryBlockCache = new Map(); // tokenHash -> { blockedUntil, message, detectedAt }

function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex').slice(0, 16);
}

function isSecondaryRateLimit(status, message) {
  if (status !== 403) return false;
  return /secondary rate limit|blocked from content creation|abuse detection|exceeded a secondary|rate limit/i.test(String(message || ''));
}

function noteSecondaryBlock(token, headers, message) {
  const retryAfter = parseInt(headers && headers['retry-after'], 10);
  const waitMs = (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60) * 1000;
  secondaryBlockCache.set(tokenHash(token), {
    blockedUntil: Date.now() + waitMs,
    message: String(message || '').slice(0, 300),
    detectedAt: Date.now(),
  });
}

function getSecondaryBlock(token) {
  const key = tokenHash(token);
  const entry = secondaryBlockCache.get(key);
  if (!entry) return null;
  if (entry.blockedUntil <= Date.now()) { secondaryBlockCache.delete(key); return null; }
  return {
    blockedUntil: entry.blockedUntil,
    retryAfterSeconds: Math.max(0, Math.ceil((entry.blockedUntil - Date.now()) / 1000)),
    message: entry.message,
  };
}

function apiRequest(method, endpoint, token, data) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, GITHUB_API);
    const options = {
      hostname: url.hostname,
      path: url.pathname + url.search,
      method,
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'MindGit/1.3',
        'Content-Type': 'application/json',
      },
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        let parsed = null;
        let parseOk = false;
        try { parsed = JSON.parse(body); parseOk = true; } catch { parseOk = false; }
        const message = parseOk && parsed && parsed.message ? String(parsed.message) : '';

        // Secondary rate-limit (content-creation/abuse-block) detecteren + cachen.
        if (isSecondaryRateLimit(res.statusCode, message)) {
          noteSecondaryBlock(token, res.headers, message);
        }

        const ok = res.statusCode >= 200 && res.statusCode < 300;
        if (ok) { resolve(parseOk ? parsed : body); return; }
        const err = withStatus(new Error(message || `HTTP ${res.statusCode}`), res.statusCode);
        if (res.headers && res.headers['retry-after']) {
          const ra = parseInt(res.headers['retry-after'], 10);
          if (Number.isFinite(ra)) err.retryAfter = ra;
        }
        reject(err);
      });
    });

    req.setTimeout(GITHUB_API_TIMEOUT_MS, () => {
      req.destroy(new Error('GitHub API request timeout'));
    });
    req.on('error', reject);
    if (data) req.write(JSON.stringify(data));
    req.end();
  });
}

function withStatus(err, status) {
  err.status = status;
  return err;
}

/**
 * Valideer een GitHub-token via GET /user.
 * - { ok: true, login }  → token werkt
 * - { ok: false, reason: 'invalid' }      → GitHub zegt 401/403 (definitief)
 * - { ok: false, reason: 'unreachable' }  → netwerk/timeout (niet definitief)
 */
async function validateGitHubToken(token) {
  if (!token) return { ok: false, reason: 'invalid' };
  try {
    const user = await apiRequest('GET', '/user', token);
    if (user && typeof user === 'object' && user.login) return { ok: true, login: user.login };
    return { ok: false, reason: 'invalid' };
  } catch (err) {
    if (err && (err.status === 401 || err.status === 403)) return { ok: false, reason: 'invalid' };
    return { ok: false, reason: 'unreachable' };
  }
}

/**
 * Primary rate-limit-status voor een token (GET /rate_limit; telt niet mee in
 * de limiet zelf). 60s gecacht; `opts.force` negeert de cache. Geeft null bij
 * fouten (worden niet gecacht, zodat de volgende check opnieuw probeert).
 */
async function getRateLimit(token, opts = {}) {
  if (!token) return null;
  const key = tokenHash(token);
  const now = Date.now();
  if (!opts.force) {
    const cached = primaryRateCache.get(key);
    if (cached && now - cached.time < PRIMARY_RATE_TTL_MS) return cached.data;
  }
  try {
    const data = await apiRequest('GET', '/rate_limit', token);
    const core = data && data.resources && data.resources.core;
    const result = core ? { limit: core.limit, remaining: core.remaining, reset: core.reset } : null;
    primaryRateCache.set(key, { data: result, time: now });
    return result;
  } catch {
    return null;
  }
}

/**
 * Puur: leid de weergave-status af uit primary + secondary. Houdt de state-
 * logica testbaar zonder netwerk.
 * state: 'ok' | 'primary-low' | 'primary-exhausted' | 'secondary-blocked' | 'unknown'
 */
function deriveRateState(primary, secondary) {
  if (secondary) return 'secondary-blocked';
  if (primary && primary.limit) {
    if (primary.remaining <= 0) return 'primary-exhausted';
    if (primary.remaining / primary.limit < 0.1) return 'primary-low';
    return 'ok';
  }
  return 'unknown';
}

/**
 * Combineer primary (opvraagbaar) + secondary (gedetecteerd bij een write)
 * rate-limit-status.
 */
async function getRateStatus(token, opts = {}) {
  const primary = await getRateLimit(token, opts);
  const secondary = getSecondaryBlock(token);
  return { primary, secondary, state: deriveRateState(primary, secondary) };
}

// Alleen voor tests: resets alle rate-limit-caches.
function __resetRateCaches() {
  primaryRateCache.clear();
  secondaryBlockCache.clear();
}

module.exports = {
  apiRequest,
  validateGitHubToken,
  getRateLimit,
  getRateStatus,
  getSecondaryBlock,
  isSecondaryRateLimit,
  noteSecondaryBlock,
  deriveRateState,
  tokenHash,
  __resetRateCaches,
  GITHUB_API,
};
