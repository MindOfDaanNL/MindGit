'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

// --- crypto ---------------------------------------------------------------
process.env.TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'; // 32-byte hex key
const { encrypt, decrypt, isEncrypted } = require('../lib/crypto');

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

test('shared: agent-kopie is identiek aan shared/git-common.js', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'shared', 'git-common.js'), 'utf8');
  const copy = fs.readFileSync(path.join(__dirname, '..', 'agent', 'src', 'git', 'common.js'), 'utf8');
  assert.strictEqual(copy, source, 'agent/src/git/common.js is verouderd; voer `npm run sync:shared` uit');
});