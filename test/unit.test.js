'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

// --- themes ---------------------------------------------------------------
const { THEMES, getThemeCss, getUserTheme, setUserTheme } = require('../lib/theme');

test('theme: Oud & Nieuw is selectable, persists and respects reduced motion', async () => {
  assert.ok(THEMES.includes('oudnieuw'));
  let stored = 'glacier';
  const pool = { query: async (sql, args) => {
    if (sql.startsWith('UPDATE')) { stored = args[0]; return { affectedRows: 1 }; }
    return [{ theme: stored }];
  } };
  assert.strictEqual(await setUserTheme(pool, 'newyear-test', 'oudnieuw'), 'oudnieuw');
  assert.strictEqual(await getUserTheme(pool, 'newyear-test'), 'oudnieuw');
  const css = getThemeCss('oudnieuw');
  assert.match(css, /body\.theme-oudnieuw/);
  assert.match(css, /newyear-firework/);
  assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.doesNotMatch(getThemeCss('glacier'), /newyear-firework/);
});

test('theme: Oud & Nieuw decoration is isolated to the selected dashboard theme', async () => {
  const ejs = require('ejs');
  const path = require('path');
  const { makeT } = require('../lib/i18n');
  const header = path.join(__dirname, '../views/partials/header.ejs');
  const render = (theme, page) => ejs.renderFile(header, {
    theme, themeCss: getThemeCss(theme), page, t: makeT('nl'), lang: 'nl',
    user: { username: 'test', role: 'user' }, messages: {}, i18nClient: {},
  });
  const festive = await render('oudnieuw', 'dashboard');
  assert.match(festive, /class="newyear-sky" aria-hidden="true"/);
  assert.match(festive, /class="newyear-logo"/);
  assert.match(festive, /class="newyear-hero"/);
  assert.match(festive, /content: '✦'/);
  const settings = await render('oudnieuw', 'settings');
  assert.doesNotMatch(settings, /<section class="newyear-hero">/);
  const normal = await render('glacier', 'dashboard');
  assert.doesNotMatch(normal, /class="newyear-sky"/);
  assert.doesNotMatch(normal, /class="newyear-logo"/);
});

test('ui: repository status displays unlinked and offline states accurately', async () => {
  const ejs = require('ejs');
  const path = require('path');
  const { makeT } = require('../lib/i18n');
  const common = {
    t: makeT('nl'), lang: 'nl', theme: 'glacier', themeCss: getThemeCss('glacier'),
    user: { username: 'test', role: 'user' }, messages: {}, i18nClient: {}, csrfInput: '',
    accounts: [], currentAccount: null, tags: [], logs: [], logEntries: '', changedFiles: '', gitStatus: '',
    nodeTask: null, nodeAssignment: null, showConflict: false, repoIsLocal: true,
  };
  const repo = { id: 7, name: 'Test', path: '/test', remote: '', color: 'gray', changes: 0, behindCount: 0, aheadCount: 0 };
  const view = path.join(__dirname, '../views/repo-view.ejs');
  const unlinked = await ejs.renderFile(view, { ...common, repo: { ...repo, status: 'ok-no-remote' } });
  assert.match(unlinked, /id="metaStatus">[\s\S]*?Geen remote gekoppeld/);
  assert.doesNotMatch(unlinked.match(/id="metaStatus">[\s\S]*?<\/div>/)[0], /Up-to-date/);
  const offline = await ejs.renderFile(view, { ...common, repo: { ...repo, status: 'node-offline' } });
  assert.match(offline, /id="metaStatus">[\s\S]*?Agent offline/);
  const clean = await ejs.renderFile(view, { ...common, repo: { ...repo, status: 'clean', color: 'green' } });
  assert.match(clean, /id="repoStatusRing"[^>]*>\s*✓/);

  const dashboard = await ejs.renderFile(path.join(__dirname, '../views/dashboard.ejs'), {
    ...common, repos: [{ ...repo, status: 'ok-no-remote' }], tagList: [], savedFilters: [],
  });
  const card = dashboard.match(/class="repo-card status-gray"[\s\S]*?<div class="repo-actions">/)[0];
  assert.match(card, /Geen remote gekoppeld/);
  assert.doesNotMatch(card, /Up-to-date/);
});

test('ui: mobile menu keeps accessibility and modal scroll state in sync', () => {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const events = {};
  const button = {
    attributes: {}, addEventListener: (name, fn) => { events['button:' + name] = fn; },
    setAttribute(name, value) { this.attributes[name] = value; }, focus() { this.focused = true; },
  };
  const classes = new Set();
  const sidebar = {
    inert: false, classList: { add: (value) => classes.add(value), remove: (value) => classes.delete(value), contains: (value) => classes.has(value) },
    addEventListener: (name, fn) => { events['sidebar:' + name] = fn; },
  };
  let backdrop = null;
  const document = {
    body: { style: {}, appendChild: (element) => { backdrop = element; } },
    getElementById: (id) => id === 'mobileMenuBtn' ? button : id === 'sidebar' ? sidebar : null,
    querySelector: (selector) => selector === '.sidebar-backdrop' ? backdrop : null,
    addEventListener: (name, fn) => { events['document:' + name] = fn; },
    createElement: () => ({ addEventListener() {}, remove() { backdrop = null; } }),
  };
  const window = { innerWidth: 375, addEventListener: (name, fn) => { events['window:' + name] = fn; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'), { document, window });
  assert.strictEqual(sidebar.inert, true);
  assert.strictEqual(button.attributes['aria-expanded'], 'false');
  events['button:click']();
  assert.strictEqual(sidebar.inert, false);
  assert.strictEqual(button.attributes['aria-expanded'], 'true');
  events['document:keydown']({ key: 'Escape' });
  assert.strictEqual(sidebar.inert, true);
  assert.strictEqual(button.focused, true);
  document.body.style.overflow = 'hidden';
  events['document:keydown']({ key: 'Escape' });
  assert.strictEqual(document.body.style.overflow, 'hidden');
  window.innerWidth = 1440;
  events['window:resize']();
  assert.strictEqual(sidebar.inert, false);
});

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

test('paths: root is alleen toegestaan als root zelf op de whitelist staat', () => {
  assert.strictEqual(isWithinRoots('/', ['/data/repos']), false);
  assert.strictEqual(isWithinRoots('/', ['/']), true);
});

test('paths: symlinked parent van een nog niet bestaand doel blijft buiten de whitelist', () => {
  const os = require('os');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-path-test-'));
  const allowed = path.join(temp, 'allowed');
  const outside = path.join(temp, 'outside');
  fs.mkdirSync(allowed);
  fs.mkdirSync(outside);
  try {
    fs.symlinkSync(outside, path.join(allowed, 'linked'), 'dir');
    assert.strictEqual(isWithinRoots(path.join(allowed, 'linked', 'new', 'repo'), [allowed]), false);
    fs.symlinkSync(path.join(outside, 'not-created-yet'), path.join(allowed, 'dangling'), 'dir');
    assert.strictEqual(isWithinRoots(path.join(allowed, 'dangling', 'repo'), [allowed]), false);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('repository access: repo lookup is scoped to the logged-in user', async () => {
  const { repoWithToken } = require('../lib/repo-access');
  const calls = [];
  const repo = { id: 8, user_id: 3 };
  const pool = { query: async (sql, params) => { calls.push({ sql, params }); return [repo]; } };
  const result = await repoWithToken(
    pool,
    { params: { repoId: '8' }, session: { user: { id: 3 } } },
    async () => ({ token: 'test-token' })
  );
  assert.deepStrictEqual(result, { repo, token: 'test-token' });
  assert.deepStrictEqual(calls[0].params, [8, 3]);

  let tokenLookupCalled = false;
  const notFound = await repoWithToken(
    { query: async (_sql, params) => { assert.deepStrictEqual(params, [8, 4]); return []; } },
    { params: { repoId: '8' }, session: { user: { id: 4 } } },
    async () => { tokenLookupCalled = true; return { token: 'should-not-run' }; }
  );
  assert.deepStrictEqual(notFound, { repo: null, token: null });
  assert.strictEqual(tokenLookupCalled, false);
});

test('session: successful regeneration resolves and errors reject', async () => {
  const { regenerateSession } = require('../lib/session');
  await assert.doesNotReject(() => regenerateSession({ session: { regenerate: (cb) => cb(null) } }));
  await assert.rejects(() => regenerateSession({ session: { regenerate: (cb) => cb(new Error('failed')) } }), /failed/);
});

test('roles migration changes the default without demoting existing admins', async () => {
  const { migrateRoleAndAudit } = require('../lib/seed');
  const statements = [];
  const pool = {
    query: async (sql) => {
      statements.push(sql);
      if (sql.includes('COLUMN_DEFAULT')) return [{ COLUMN_DEFAULT: "'admin'" }];
      if (sql.includes("WHERE role = 'admin'")) return [{ id: 12 }];
      return [];
    },
  };

  await migrateRoleAndAudit(pool, async () => true);
  assert.ok(statements.some((sql) => sql.includes("DEFAULT 'user'")));
  assert.ok(!statements.some((sql) => sql.includes("SET role = 'user' WHERE role = 'admin'")));
});

test('roles migration promotes one existing user if none is admin', async () => {
  const { migrateRoleAndAudit } = require('../lib/seed');
  const statements = [];
  const pool = {
    query: async (sql) => {
      statements.push(sql);
      if (sql.includes("WHERE role = 'admin'")) return [];
      if (sql.includes('SELECT id FROM users ORDER BY id ASC LIMIT 1')) return [{ id: 4 }];
      return [];
    },
  };

  await migrateRoleAndAudit(pool, async () => false);
  assert.ok(statements.some((sql) => sql.includes("DEFAULT 'user'")));
  assert.ok(statements.some((sql) => sql.includes("UPDATE users SET role = 'admin' WHERE id = ?")));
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

const fileEditor = require('../lib/file-editor');

test('file editor: list, read, save with version check, create, rename and delete inside repo', async () => {
  const os = require('os');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-file-editor-'));
  const repo = path.join(temp, 'repo');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'src'));
  fs.writeFileSync(path.join(repo, 'src', 'app.js'), 'const oldValue = 1;\n');

  try {
    const tree = await fileEditor.listDirectory(repo, 'src');
    assert.deepStrictEqual(tree.entries.map((entry) => entry.name), ['app.js']);
    const original = await fileEditor.readFile(repo, 'src/app.js');
    assert.strictEqual(original.content, 'const oldValue = 1;\n');

    const updated = await fileEditor.writeFile(repo, 'src/app.js', 'const newValue = 2;\n', original.hash);
    assert.strictEqual(updated.content, 'const newValue = 2;\n');
    await assert.rejects(
      () => fileEditor.writeFile(repo, 'src/app.js', 'stale edit', original.hash),
      (error) => error.code === 'FILE_CHANGED'
    );

    const created = await fileEditor.createFile(repo, 'src/new.js', 'export {};\n');
    assert.strictEqual(created.content, 'export {};\n');
    await fileEditor.renameFile(repo, 'src/new.js', 'src/renamed.js');
    const renamed = await fileEditor.readFile(repo, 'src/renamed.js');
    await fileEditor.deleteFile(repo, 'src/renamed.js', renamed.hash);
    await assert.rejects(() => fileEditor.readFile(repo, 'src/renamed.js'), (error) => error.code === 'NOT_FOUND');

    await assert.rejects(() => fileEditor.readFile(repo, '../outside'), (error) => error.code === 'INVALID_PATH');
    await assert.rejects(() => fileEditor.readFile(repo, '.git/config'), (error) => error.code === 'INVALID_PATH');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('file editor: refuses symlinks, binary files and oversize files', async () => {
  const os = require('os');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-file-editor-safe-'));
  const repo = path.join(temp, 'repo');
  const outside = path.join(temp, 'outside.txt');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  fs.writeFileSync(outside, 'outside');
  fs.writeFileSync(path.join(repo, 'binary.bin'), Buffer.from([0, 1, 2]));
  fs.writeFileSync(path.join(repo, 'large.txt'), Buffer.alloc(fileEditor.MAX_FILE_BYTES + 1, 65));

  try {
    fs.symlinkSync(outside, path.join(repo, 'linked.txt'));
    await assert.rejects(() => fileEditor.readFile(repo, 'linked.txt'), (error) => error.code === 'SYMLINK_NOT_ALLOWED');
    await assert.rejects(() => fileEditor.readFile(repo, 'binary.bin'), (error) => error.code === 'BINARY_FILE');
    await assert.rejects(() => fileEditor.readFile(repo, 'large.txt'), (error) => error.code === 'FILE_TOO_LARGE');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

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

// --- sync-lock (per-repo sync-mutex) --------------------------------------
const syncLock = require('../lib/sync-lock');

test('sync-lock: tweede aanroep met dezelfde key krijgt de busy-sentinel', async () => {
  syncLock.__clear();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const first = syncLock.runExclusive('repo-a', async () => { await gate; return 'first'; });
  await new Promise((resolve) => setImmediate(resolve)); // laat de eerste lock zijn greep
  const second = await syncLock.runExclusive('repo-a', async () => 'second', 'BUSY');
  assert.equal(second, 'BUSY');
  release();
  assert.equal(await first, 'first');
  // Na release is de key weer vrij.
  assert.equal(await syncLock.runExclusive('repo-a', async () => 'third'), 'third');
  syncLock.__clear();
});

test('sync-lock: verschillende keys draaien parallel', async () => {
  syncLock.__clear();
  const order = [];
  await Promise.all([
    syncLock.runExclusive('key-a', async () => {
      order.push('a-start');
      await new Promise((resolve) => setTimeout(resolve, 25));
      order.push('a-end');
    }),
    syncLock.runExclusive('key-b', async () => {
      order.push('b-start');
      order.push('b-end');
    }),
  ]);
  assert.deepEqual(order, ['a-start', 'b-start', 'b-end', 'a-end']);
  syncLock.__clear();
});

test('sync-lock: lege key is altijd bezet (fail-safe)', async () => {
  syncLock.__clear();
  const result = await syncLock.runExclusive('', async () => 'nope', 'BUSY');
  assert.equal(result, 'BUSY');
});

test('sync-lock: lock wordt vrijgegeven ook bij een fouende fn', async () => {
  syncLock.__clear();
  await assert.rejects(
    syncLock.runExclusive('key-x', async () => { throw new Error('boom'); }),
    /boom/
  );
  assert.equal(await syncLock.runExclusive('key-x', async () => 'ok'), 'ok');
  syncLock.__clear();
});
