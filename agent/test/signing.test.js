'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const {
  canonicalize,
  signaturePayload,
  verifyManifestSignature,
  signManifest,
  DEFAULT_SIGNING_PUBKEY,
} = require('../src/update/signing');

const keys = crypto.generateKeyPairSync('ed25519');
const otherKeys = crypto.generateKeyPairSync('ed25519');
const pubB64 = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const otherPubB64 = otherKeys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

test('canonicalize sorteert keys en is deterministisch', () => {
  const a = canonicalize({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } });
  const b = canonicalize({ a: { c: [3, { e: 5, f: 4 }], d: 2 }, b: 1 });
  assert.equal(a, b);
  assert.equal(a, '{"a":{"c":[3,{"e":5,"f":4}],"d":2},"b":1}');
});

test('sign/verify roundtrip slaagt', () => {
  const manifest = { version: '1.2.3', files: { 'a.js': 'abc123' } };
  const signed = signManifest(manifest, keys.privateKey);
  assert.ok(typeof signed.signature === 'string' && signed.signature.length > 0);
  assert.equal(verifyManifestSignature(signed, pubB64), true);
});

test('verify faalt bij een getamperd manifest', () => {
  const signed = signManifest({ version: '1.0.0', files: { 'a.js': 'hash-voor' } }, keys.privateKey);
  signed.files['a.js'] = 'hash-na'; // aanvaller verandert de hash na signing
  assert.equal(verifyManifestSignature(signed, pubB64), false);
});

test('verify faalt bij een verkeerde public key', () => {
  const signed = signManifest({ version: '1.0.0', files: {} }, keys.privateKey);
  assert.equal(verifyManifestSignature(signed, otherPubB64), false);
});

test('verify faalt bij ontbrekende/lege signature of key', () => {
  assert.equal(verifyManifestSignature({ version: '1.0.0', files: {} }, pubB64), false);
  assert.equal(verifyManifestSignature({ version: '1.0.0', signature: '' }, pubB64), false);
  assert.equal(verifyManifestSignature(null, pubB64), false);
  const signed = signManifest({ version: '1.0.0', files: {} }, keys.privateKey);
  assert.equal(verifyManifestSignature(signed, ''), false);
  assert.equal(verifyManifestSignature(signed, 'geen-geldige-base64!!!'), false);
});

test('signaturePayload laat het signature-veld buiten beschouwing', () => {
  const manifest = { version: '1.0.0', files: { 'a.js': 'x' } };
  const signed = signManifest(manifest, keys.privateKey);
  assert.equal(signaturePayload(signed), signaturePayload(manifest));
});

test('DEFAULT_SIGNING_PUBKEY is een geldige SPKI-base64 key', () => {
  const key = crypto.createPublicKey({
    key: Buffer.from(DEFAULT_SIGNING_PUBKEY, 'base64'),
    format: 'der',
    type: 'spki',
  });
  assert.equal(key.asymmetricKeyType, 'ed25519');
});
