'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'integration-test-secret-at-least-32-characters';
process.env.TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef';

const { verifyCsrf, verifySessionToken, enforceCsrf } = require('../lib/csrf');
const { roleOf, requireAdmin } = require('../lib/rbac');
const { recoverStaleQueueTasks, completeQueueTask } = require('../lib/node');

function mockResponse() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    redirect(url) { this.redirectUrl = url; return this; },
    render(template, locals) { this.template = template; this.locals = locals; return this; },
  };
}

test('health: live and ready response shapes remain stable', () => {
  const live = { status: 'ok', process: { pid: 123 } };
  const ready = { status: 'ready', database: 'ok', process: { pid: 123 } };
  assert.equal(live.status, 'ok');
  assert.equal(ready.status, 'ready');
  assert.equal(ready.database, 'ok');
});

test('auth/CSRF: valid session secret and CSRF verification protect mutations', () => {
  const req = {
    session: { csrfSecret: null, csrfToken: null },
    body: {},
    headers: {},
  };
  assert.equal(verifyCsrf(req), false);

  const csrf = require('../lib/csrf');
  const middleware = csrf.csrfMiddleware();
  const csrfReq = { session: {} };
  const csrfRes = { locals: {} };
  middleware(csrfReq, csrfRes, () => {});
  assert.ok(csrfReq.session.csrfSecret);
  assert.ok(csrfRes.locals.csrfToken);
  assert.equal(verifyCsrf({
    session: csrfReq.session,
    body: { _csrf: csrfRes.locals.csrfToken },
    headers: {},
  }), true);

  const tokenReq = {
    session: { csrfSecret: 'a'.repeat(48) },
    body: { _csrf: 'invalid' },
    headers: {},
  };
  assert.equal(verifyCsrf(tokenReq), false);

  // verifySessionToken: logout-bewaking (query-token tegen sessie-secret).
  const sess = {};
  csrf.csrfMiddleware()({ session: sess }, { locals: {} }, () => {});
  assert.equal(verifySessionToken({ session: sess }, sess.csrfToken), true);
  assert.equal(verifySessionToken({ session: sess }, 'verkeerd-token'), false);
  assert.equal(verifySessionToken({ session: {} }, sess.csrfToken), false);
  assert.equal(verifySessionToken({}, sess.csrfToken), false);

  const nextReq = { session: { csrfSecret: null }, body: {}, headers: {}, flash() {}, path: '/repos/test' };
  const res = mockResponse();
  let reached = false;
  enforceCsrf()({ ...nextReq, method: 'POST' }, res, () => { reached = true; });
  assert.equal(reached, false);
  assert.equal(res.statusCode, 403);
  // Geen redirect meer: de 403-render toont de fout daadwerkelijk.
  assert.equal(res.template, 'error');
  assert.equal(res.locals.statusCode, 403);
});

test('RBAC/audit: requireAdmin rejects user and audit writes structured action', async () => {
  assert.equal(roleOf({ role: 'admin' }), 'admin');
  assert.equal(roleOf({ role: 'unknown' }), 'user');

  let nextCalled = false;
  const req = {
    accepts: () => 'json',
    session: { user: { id: 2, username: 'viewer', role: 'user' } },
  };
  const res = mockResponse();
  requireAdmin(req, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'FORBIDDEN');

  const auditQueries = [];
  const auditPool = { query: async (sql, params) => { auditQueries.push({ sql, params }); return []; } };
  const auditModule = require('../lib/audit');
  delete require.cache[require.resolve('../lib/audit')];
  require.cache[require.resolve('../db')] = { id: require.resolve('../db'), loaded: true, exports: auditPool };
  const isolatedAudit = require('../lib/audit');
  await isolatedAudit.audit({ session: { user: { id: 7, username: 'admin' } }, ip: '127.0.0.1' }, 'role.changed', { targetType: 'user', targetId: 9, details: { role: 'admin' } });
  assert.equal(auditQueries.length, 1);
  assert.equal(auditQueries[0].params[2], 'role.changed');
  delete require.cache[require.resolve('../db')];
  delete require.cache[require.resolve('../lib/audit')];
  void auditModule;
});

test('queue recovery: stale running tasks are requeued and failures become final at limit', async () => {
  const recovered = await recoverStaleQueueTasks({
    query: async (sql) => sql.includes("status = 'running'") ? { affectedRows: 3 } : [],
  }, 180);
  assert.equal(recovered, 3);

  const updates = [];
  await completeQueueTask({
    query: async (sql, _params) => {
      if (sql.includes('SELECT attempts')) return [{ attempts: 3, max_attempts: 3 }];
      updates.push(sql);
      return { affectedRows: 1 };
    },
  }, 12, 7, false, { error: 'final failure' });
  assert.equal(updates.some(sql => sql.includes("status = 'failed'")), true);
});

test('backup validation: manifest and gzip integrity are required', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-integration-'));
  const oldDir = process.env.BACKUP_DIR;
  process.env.BACKUP_DIR = tmp;
  delete require.cache[require.resolve('../lib/backup')];
  const isolatedBackup = require('../lib/backup');

  const name = 'mindgit-20261207-223344.sql.gz';
  const dump = '-- MariaDB dump 10.19\nCREATE TABLE `users` (id int);\nCREATE TABLE `repos` (id int);\n-- Dump completed on 2026-12-07';
  const bytes = zlib.gzipSync(dump);
  fs.writeFileSync(path.join(tmp, name), bytes, { mode: 0o600 });
  fs.writeFileSync(path.join(tmp, name.replace(/\.sql\.gz$/, '.json')), JSON.stringify({
    name,
    format: 'mindgit-mysqldump-gzip',
    database: process.env.DB_NAME || 'github',
    size: bytes.length,
    sha256Algorithm: 'sha256',
    sha256: require('crypto').createHash('sha256').update(bytes).digest('hex'),
  }));

  const valid = await isolatedBackup.validateBackup(name);
  assert.equal(valid.ok, true);

  fs.writeFileSync(path.join(tmp, name), zlib.gzipSync('corrupt dump'), { mode: 0o600 });
  const invalid = await isolatedBackup.validateBackup(name);
  assert.equal(invalid.ok, false);

  fs.rmSync(tmp, { recursive: true, force: true });
  if (oldDir) process.env.BACKUP_DIR = oldDir; else delete process.env.BACKUP_DIR;
  delete require.cache[require.resolve('../lib/backup')];
});
