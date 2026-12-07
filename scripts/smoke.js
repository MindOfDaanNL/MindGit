'use strict';

/* eslint-disable no-console */

const http = require('http');

const port = Number(process.env.PORT || 3050);
const host = process.env.SMOKE_HOST || '127.0.0.1';

function get(path) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host, port, path, timeout: 5000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('timeout', () => req.destroy(new Error('Smoke check timed out')));
    req.on('error', reject);
  });
}

(async () => {
  const live = await get('/health/live');
  if (live.status !== 200) throw new Error(`Liveness failed: HTTP ${live.status}`);

  const ready = await get('/health/ready');
  if (ready.status !== 200) throw new Error(`Readiness failed: HTTP ${ready.status}: ${ready.body}`);

  console.log(`Smoke OK: live=${live.status}, ready=${ready.status}`);
})().catch((err) => {
  console.error(`Smoke failed: ${err.message}`);
  process.exit(1);
});
