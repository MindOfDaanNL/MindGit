'use strict';

// Signing van het update-manifest (Ed25519).
//
// Het manifest (bestandshashes + versie) wordt bij een release ondertekend
// met de private key; de agent verifieert de handtekening met de publieke
// key hieronder. Zo beschermt hash-verificatie niet alleen tegen corruptie,
// maar ook tegen een aanvaller die de bron-repo kan wijzigen: zonder private
// key is geen geldig (getamper) manifest te produceren.
//
// Private key: blijft op de release-machine
//   (standaard ~/.mindgit-agent-signing/private.pem, zie scripts/generate-manifest.js).
// Publieke key-override (testen/omgevingen): config.updateSigningPubkey
//   of env UPDATE_SIGNING_PUBKEY (SPKI DER, base64).

const crypto = require('crypto');

// Publieke Ed25519-key (SPKI DER, base64) van de MindGit-agent-releases.
const DEFAULT_SIGNING_PUBKEY = 'MCowBQYDK2VwAyEAgC3wJ3jn/S2vEDUD/uAzNueGILbouHyWUbZoTfELpSA=';

/**
 * Stabiele JSON-serialisatie: keys alfabetisch gesorteerd, geen whitespace.
 * Zodat signing en verificatie precies dezelfde bytes overenkomen, ook nadat
 * het manifest via JSON.parse is gegaan.
 */
function canonicalize(obj) {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return '[' + obj.map(canonicalize).join(',') + ']';
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalize(obj[k])).join(',') + '}';
}

/** De payload die geverifieerd/gesigneerd wordt: het manifest zonder signature-veld. */
function signaturePayload(manifest) {
  const rest = { ...manifest };
  delete rest.signature;
  return canonicalize(rest);
}

/** Verifieer de Ed25519-handtekening van een manifest. false bij twijfel. */
function verifyManifestSignature(manifest, pubkeyBase64) {
  if (!manifest || typeof manifest !== 'object') return false;
  if (typeof manifest.signature !== 'string' || !manifest.signature) return false;
  const keyMaterial = pubkeyBase64 || DEFAULT_SIGNING_PUBKEY;
  if (typeof keyMaterial !== 'string' || !keyMaterial) return false;
  try {
    const key = crypto.createPublicKey({
      key: Buffer.from(keyMaterial, 'base64'),
      format: 'der',
      type: 'spki',
    });
    const sig = Buffer.from(manifest.signature, 'base64');
    return crypto.verify(null, Buffer.from(signaturePayload(manifest), 'utf8'), key, sig);
  } catch {
    return false;
  }
}

/** Signeer een manifest (voegt het signature-veld toe). Voor releases. */
function signManifest(manifest, privateKey) {
  const sig = crypto.sign(null, Buffer.from(signaturePayload(manifest), 'utf8'), privateKey);
  return { ...manifest, signature: sig.toString('base64') };
}

module.exports = {
  DEFAULT_SIGNING_PUBKEY,
  canonicalize,
  signaturePayload,
  verifyManifestSignature,
  signManifest,
};
