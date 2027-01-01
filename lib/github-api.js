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
          else reject(new Error(json.message || `HTTP ${res.statusCode}`));
        } catch {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(body);
          else reject(new Error(`HTTP ${res.statusCode}`));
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

module.exports = { apiRequest, GITHUB_API };
