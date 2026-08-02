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

test('git: tokenize split op whitespace, respecteert quotes', () => {
  assert.deepStrictEqual(tokenize('status --porcelain'), ['status', '--porcelain']);
  assert.deepStrictEqual(tokenize('commit -m "auto-sync: nu"'), ['commit', '-m', 'auto-sync: nu']);
  assert.deepStrictEqual(tokenize("commit -m 'boom schijf'"), ['commit', '-m', 'boom schijf']);
});