'use strict';

const https = require('https');

const GITHUB_API = 'https://api.github.com';
// Timeout zodat een hangende GitHub-API-call een request nooit blokkeert.
const GITHUB_API_TIMEOUT_MS = parseInt(process.env.GITHUB_API_TIMEOUT_MS || '15000', 10);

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
        try {
          const json = JSON.parse(body);
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(json);
          else reject(withStatus(new Error(json.message || `HTTP ${res.statusCode}`), res.statusCode));
        } catch {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(body);
          else reject(withStatus(new Error(`HTTP ${res.statusCode}`), res.statusCode));
        }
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
 * Rate-limit-status voor een token ophalen. Het /rate_limit-einde telt
 * niet mee against de eigen limiet. Geeft null bij fouten.
 */
async function getRateLimit(token) {
  if (!token) return null;
  try {
    const data = await apiRequest('GET', '/rate_limit', token);
    const core = data && data.resources && data.resources.core;
    if (!core) return null;
    return { limit: core.limit, remaining: core.remaining, reset: core.reset };
  } catch {
    return null;
  }
}

module.exports = { apiRequest, validateGitHubToken, getRateLimit, GITHUB_API };
