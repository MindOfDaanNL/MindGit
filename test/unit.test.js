'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

// --- crypto ---------------------------------------------------------------
process.env.TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'; // 32-byte hex key
const { encrypt, decrypt, isEncrypted, getKey } = require('../lib/crypto');

test('crypto: encrypt/decrypt roundtrip', () => {
  const secret = 'ghp_0123456789abcdef';
  const enc = encrypt(secret);
  assert.ok(isEncrypted(enc), 'value moet enc:-prefix hebben');
  assert.notStrictEqual(enc, secret, 'ciphertext != plaintext');
  assert.strictEqual(decrypt(enc), secret, 'decrypt herstelt plaintext');
});

test('crypto: legacy plaintext wordt transparant doorgegeven', () => {
  assert.strictEqual(decrypt('plain-legacy-token'), 'plain-legacy-token');
  assert.strictEqual(isEncrypted('plain'), false);
});

test('crypto: al versleutelde waarde wordt niet dubbel versleuteld', () => {
  const enc = encrypt('abc');
  assert.strictEqual(encrypt(enc), enc);
});

test('crypto: key-validator accepteert geldige 32-byte key', () => {
  assert.strictEqual(getKey().length, 32);
});

test('crypto: key-validator weigert ontbrekende key', () => {
  const original = process.env.TOKEN_ENCRYPTION_KEY;
  delete process.env.TOKEN_ENCRYPTION_KEY;
  assert.throws(() => getKey(), /niet ingesteld/);
  process.env.TOKEN_ENCRYPTION_KEY = original;
});

test('crypto: explicit key rotation reencrypts and reads with new key', () => {
  const { encryptWithKey, decryptWithKey, parseKey } = require('../lib/crypto');
  const oldKey = '0123456789abcdef0123456789abcdef';
  const newKey = 'abcdef0123456789abcdef0123456789';
  const encryptedOld = encryptWithKey('secret-token', oldKey);
  assert.strictEqual(decryptWithKey(encryptedOld, oldKey), 'secret-token');
  const encryptedNew = encryptWithKey(decryptWithKey(encryptedOld, oldKey), newKey);
  assert.strictEqual(decryptWithKey(encryptedNew, newKey), 'secret-token');
  assert.throws(() => decryptWithKey(encryptedNew, oldKey), /unsupported|final|auth/i);
  assert.strictEqual(parseKey(oldKey).length, 32);
});

// --- paths ------------------------------------------------------------
const { isWithinRoots } = require('../lib/paths');

test('paths: isWithinRoots accepteert binnen de root', () => {
  assert.ok(isWithinRoots('/data/repos/a', ['/data/repos']));
  assert.ok(isWithinRoots('/data/repos', ['/data/repos']));
});

test('paths: isWithinRoots weigert buiten de root', () => {
  assert.strictEqual(isWithinRoots('/data/other', ['/data/repos']), false);
  assert.strictEqual(isWithinRoots('/data/reposx', ['/data/repos']), false);
});

// --- git tokenizer ----------------------------------------------------
const { tokenize } = require('../lib/git');
const {
  cleanRemoteUrl,
  parseCount,
  computeStatusKey,
  buildStatus,
  createFetchThrottle,
} = require('../shared/git-common');
const fs = require('fs');
const path = require('path');

test('git: tokenize split op whitespace, respecteert quotes', () => {
  assert.deepStrictEqual(tokenize('status --porcelain'), ['status', '--porcelain']);
  assert.deepStrictEqual(tokenize('commit -m "auto-sync: nu"'), ['commit', '-m', 'auto-sync: nu']);
  assert.deepStrictEqual(tokenize("commit -m 'boom schijf'"), ['commit', '-m', 'boom schijf']);
});

test('git: cleanRemoteUrl verwijdert credentials bij elke host', () => {
  assert.strictEqual(cleanRemoteUrl('https://ghp_secret@github.com/a/b.git'), 'https://github.com/a/b');
  assert.strictEqual(cleanRemoteUrl('http://user:pw@gitlab.example.com/a/b.git'), 'http://gitlab.example.com/a/b');
  assert.strictEqual(cleanRemoteUrl('https://github.com/a/b'), 'https://github.com/a/b');
  assert.strictEqual(cleanRemoteUrl(''), '');
});

test('git: parseCount en statusclassificatie', () => {
  assert.strictEqual(parseCount('12'), 12);
  assert.strictEqual(parseCount('0'), 0);
  assert.strictEqual(parseCount(null), 0);
  assert.strictEqual(parseCount('abc'), 0);
  assert.strictEqual(computeStatusKey(0, 0), 'clean');
  assert.strictEqual(computeStatusKey(1, 0), 'changes');
  assert.strictEqual(computeStatusKey(0, 1), 'behind');
  assert.strictEqual(computeStatusKey(2, 3), 'both');

  const st = buildStatus({ changes: 0, behindCount: 2, branch: 'main', remote: 'github.com/a/b' });
  assert.strictEqual(st.status, 'behind');
  assert.strictEqual(st.icon, '\u2193');
  assert.strictEqual(st.color, 'cyan');
});

test('git: fetch-throttle geeft mislukte fetch direct vrij', async () => {
  const throttle = createFetchThrottle(60000);
  assert.strictEqual(throttle.shouldFetch('/repo'), true);
  assert.strictEqual(throttle.shouldFetch('/repo'), false, 'tweede call binnen interval wordt geblokkeerd');
  throttle.markFailure('/repo');
  assert.strictEqual(throttle.shouldFetch('/repo'), true, 'na mislukking mag opnieuw');
  throttle.markSuccess('/repo');
  assert.ok(throttle.lastFetchAt('/repo'));
  assert.strictEqual(throttle.shouldFetch('/repo'), false);
  assert.strictEqual(throttle.shouldFetch('/repo', { skipFetch: true }), false);
});

test('crypto: key rotation rejects identical keys', async () => {
  const { rotateEncryptionKey } = require('../lib/crypto');
  const key = '0123456789abcdef0123456789abcdef';
  await assert.rejects(() => rotateEncryptionKey({}, key, key), /hetzelfde/);
});

test('backup: validation requires a matching manifest', async () => {
  const fs = require('fs');
  const os = require('os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-backup-test-'));
  const oldDir = process.env.BACKUP_DIR;
  process.env.BACKUP_DIR = tmp;
  delete require.cache[require.resolve('../lib/backup')];
  const backup = require('../lib/backup');
  const name = 'mindgit-20261207-223344.sql.gz';
  const zlib = require('zlib');
  const dump = '-- MariaDB dump 10.19\nCREATE TABLE `users` (id int);\nCREATE TABLE `repos` (id int);\n-- Dump completed on 2026-12-07';
  fs.writeFileSync(path.join(tmp, name), zlib.gzipSync(dump), { mode: 0o600 });
  fs.writeFileSync(path.join(tmp, name.replace(/\.sql\.gz$/, '.json')), JSON.stringify({ name, format: 'mindgit-mysqldump-gzip', database: process.env.DB_NAME || 'github', size: fs.statSync(path.join(tmp, name)).size, sha256Algorithm: 'sha256', sha256: require('crypto').createHash('sha256').update(fs.readFileSync(path.join(tmp, name))).digest('hex') }));
  const result = await backup.validateBackup(name);
  assert.strictEqual(result.ok, true);
  fs.rmSync(tmp, { recursive: true, force: true });
  if (oldDir) process.env.BACKUP_DIR = oldDir; else delete process.env.BACKUP_DIR;
  delete require.cache[require.resolve('../lib/backup')];
});

test('shared: agent-kopie is identiek aan shared/git-common.js', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'shared', 'git-common.js'), 'utf8');
  const copy = fs.readFileSync(path.join(__dirname, '..', 'agent', 'src', 'git', 'common.js'), 'utf8');
  assert.strictEqual(copy, source, 'agent/src/git/common.js is verouderd; voer `npm run sync:shared` uit');
});

// --- node queue hardening -----------------------------------------------
const nodeLib = require('../lib/node');

test('node queue: duplicate queued/running sync is deduplicated', async () => {
  let insertCount = 0;
  const pool = {
    query: async (sql, _params) => {
      if (sql.includes('SELECT id FROM node_sync_queue')) return [{ id: 42 }];
      if (sql.includes('INSERT INTO node_sync_queue')) { insertCount++; return { insertId: 99 }; }
      return [];
    },
  };
  const first = await nodeLib.queueSyncTask(pool, 7, 9, 'sync', null, 5);
  const second = await nodeLib.queueSyncTask(pool, 7, 9, 'sync', null, 5);
  assert.strictEqual(first, 42);
  assert.strictEqual(second, 42);
  assert.strictEqual(insertCount, 0);
});

test('node queue: stale running tasks are reset to queued', async () => {
  let updateCount = 0;
  const pool = {
    query: async (sql) => {
      if (sql.includes("SET status = 'queued'")) updateCount++;
      return { affectedRows: updateCount ? 2 : 0 };
    },
  };
  assert.strictEqual(await nodeLib.recoverStaleQueueTasks(pool, 180), 2);
});

test('node queue: bounded retry marks final failure', async () => {
  const updates = [];
  const pool = {
    query: async (sql, _params) => {
      if (sql.includes('SELECT attempts')) return [{ attempts: 3, max_attempts: 3 }];
      updates.push({ sql });
      return { affectedRows: 1 };
    },
  };
  await nodeLib.completeQueueTask(pool, 12, 7, false, { error: 'failed' });
  assert.ok(updates.some(x => x.sql.includes("status = 'failed'")));
});

test.after(async () => {
  try {
    const db = require('../db');
    if (db && typeof db.end === 'function') await db.end();
  } catch {
    // Pool sluiting is optioneel in de test-opruiming.
  }
});
