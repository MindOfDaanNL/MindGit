'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

const crypto = require('crypto');

const { applyUpdate, sha256, resolveUpdatePath } = require('../src/update/updater');
const { signManifest } = require('../src/update/signing');
const { createSilentLogger } = require('../src/logger');

// Test-sleutelpaar: de productiesleutel komt niet in tests voor.
const testKeys = crypto.generateKeyPairSync('ed25519');
const testPubB64 = testKeys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

const config = {
  updateRepo: 'MindDev058/Mindgit-agent',
  updateBranch: 'master',
  updatePath: '',
  updateVerify: true,
  updateSigningPubkey: testPubB64,
};

function makeFetcher(files, manifest) {
  const signed = signManifest(manifest, testKeys.privateKey);
  return async (url) => {
    const name = url.split('/').pop();
    if (name === 'update-manifest.json') return JSON.stringify(signed);
    return Object.prototype.hasOwnProperty.call(files, name) ? files[name] : null;
  };
}

test('applyUpdate schrijft geverifieerde bestanden atomisch weg met .bak', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-update-'));
  fs.writeFileSync(path.join(root, 'index.js'), 'oude inhoud');
  fs.writeFileSync(path.join(root, 'package.json'), '{"version":"1.0.0"}');

  const files = { 'index.js': 'nieuwe inhoud', 'package.json': '{"version":"2.0.0"}' };
  const manifest = {
    version: '2.0.0',
    files: { 'index.js': sha256(files['index.js']), 'package.json': sha256(files['package.json']) },
  };

  const result = await applyUpdate(config, createSilentLogger(), '2.0.0', 'master', {
    root,
    fetch: makeFetcher(files, manifest),
    runInstall: false,
  });

  assert.equal(result.updated, true);
  assert.equal(result.changed, 2);
  assert.equal(fs.readFileSync(path.join(root, 'index.js'), 'utf8'), 'nieuwe inhoud');
  assert.equal(fs.readFileSync(path.join(root, 'index.js.bak'), 'utf8'), 'oude inhoud');

  fs.rmSync(root, { recursive: true, force: true });
});

test('applyUpdate slaat bestanden met een verkeerde hash over', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-update-'));
  fs.writeFileSync(path.join(root, 'index.js'), 'origineel');

  const files = { 'index.js': 'kwaadaardig' };
  const manifest = { version: '9.9.9', files: { 'index.js': sha256('iets anders') } };

  const result = await applyUpdate(config, createSilentLogger(), '9.9.9', 'master', {
    root,
    fetch: makeFetcher(files, manifest),
    runInstall: false,
  });

  assert.equal(result.updated, false);
  assert.equal(result.changed, 0);
  assert.equal(result.failed, 1);
  assert.equal(fs.readFileSync(path.join(root, 'index.js'), 'utf8'), 'origineel');

  fs.rmSync(root, { recursive: true, force: true });
});

test('applyUpdate doet niets als bestanden al gelijk zijn', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-update-'));
  const content = 'zelfde';
  fs.writeFileSync(path.join(root, 'index.js'), content);

  const manifest = { version: '2.0.0', files: { 'index.js': sha256(content) } };
  const result = await applyUpdate(config, createSilentLogger(), '2.0.0', 'master', {
    root,
    fetch: makeFetcher({ 'index.js': content }, manifest),
    runInstall: false,
  });

  assert.equal(result.updated, false);
  assert.equal(result.changed, 0);
  assert.equal(result.failed, 0);

  fs.rmSync(root, { recursive: true, force: true });
});

test('applyUpdate weigert paden die de agent-root verlaten', async () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-update-path-'));
  const root = path.join(parent, 'agent');
  const outside = path.join(parent, 'outside.txt');
  fs.mkdirSync(root);
  const content = 'must not be written';
  const manifest = { version: '2.0.0', files: { '../outside.txt': sha256(content) } };

  const result = await applyUpdate(config, createSilentLogger(), '2.0.0', 'master', {
    root,
    fetch: makeFetcher({ 'outside.txt': content }, manifest),
    runInstall: false,
  });

  assert.equal(result.updated, false);
  assert.equal(result.failed, 1);
  assert.equal(fs.existsSync(outside), false);
  assert.equal(resolveUpdatePath(root, 'src/agent.js'), path.join(root, 'src', 'agent.js'));
  assert.equal(resolveUpdatePath(root, '../outside.txt'), null);
  assert.equal(resolveUpdatePath(root, 'C:\\outside.txt'), null);

  fs.rmSync(parent, { recursive: true, force: true });
});

test('applyUpdate weigert updates zonder manifest als verificatie aan staat', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-update-manifest-'));
  const result = await applyUpdate(config, createSilentLogger(), '2.0.0', 'master', {
    root,
    fetch: async () => null,
    runInstall: false,
  });

  assert.equal(result.updated, false);
  assert.equal(result.failed, 1);
  assert.equal(fs.readdirSync(root).length, 0);
  fs.rmSync(root, { recursive: true, force: true });
});

test('applyUpdate weigert een manifest zonder geldige signature', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-update-unsigned-'));
  fs.writeFileSync(path.join(root, 'index.js'), 'origineel');

  const files = { 'index.js': 'nieuwe inhoud' };
  const unsignedManifest = {
    version: '2.0.0',
    files: { 'index.js': sha256(files['index.js']) },
  };

  const result = await applyUpdate(config, createSilentLogger(), '2.0.0', 'master', {
    root,
    fetch: async (url) => (url.endsWith('update-manifest.json')
      ? JSON.stringify(unsignedManifest)
      : files['index.js']),
    runInstall: false,
  });

  assert.equal(result.updated, false);
  assert.equal(result.error, 'Manifest-signature ongeldig');
  assert.equal(fs.readFileSync(path.join(root, 'index.js'), 'utf8'), 'origineel');
  fs.rmSync(root, { recursive: true, force: true });
});

test('applyUpdate weigert een gemanipuleerd manifest (hash gewijzigd na signing)', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-update-tamper-'));
  fs.writeFileSync(path.join(root, 'index.js'), 'origineel');

  // Manifest signeren met de "goede" hashes, daarna de files-map manipuleren
  // (simuleert een aanvaller die kwaadwillige code + hashes in het manifest zet).
  const manifest = { version: '2.0.0', files: { 'index.js': sha256('harmlode inhoud') } };
  const signed = signManifest(manifest, testKeys.privateKey);
  signed.files['index.js'] = sha256('kwaadaardige inhoud');

  const result = await applyUpdate(config, createSilentLogger(), '2.0.0', 'master', {
    root,
    fetch: async (url) => (url.endsWith('update-manifest.json')
      ? JSON.stringify(signed)
      : 'kwaadaardige inhoud'),
    runInstall: false,
  });

  assert.equal(result.updated, false);
  assert.equal(result.error, 'Manifest-signature ongeldig');
  assert.equal(fs.readFileSync(path.join(root, 'index.js'), 'utf8'), 'origineel');
  fs.rmSync(root, { recursive: true, force: true });
});

test('applyUpdate met updateVerify=false eist geen signature (oude gedrag)', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mindgit-update-noverify-'));
  fs.writeFileSync(path.join(root, 'index.js'), 'origineel');

  const manifest = { version: '2.0.0', files: { 'index.js': sha256('nieuwe inhoud') } };
  const result = await applyUpdate(
    { ...config, updateVerify: false },
    createSilentLogger(), '2.0.0', 'master',
    {
      root,
      fetch: async (url) => (url.endsWith('update-manifest.json')
        ? JSON.stringify(manifest)
        : 'nieuwe inhoud'),
      runInstall: false,
    }
  );

  assert.equal(result.updated, true);
  assert.equal(fs.readFileSync(path.join(root, 'index.js'), 'utf8'), 'nieuwe inhoud');
  fs.rmSync(root, { recursive: true, force: true });
});
