#!/usr/bin/env node
'use strict';

// Genereert het Ed25519-sleutelpaar voor het ondertekenen van
// update-manifest.json. Doe dit EENMALIG (of bij key-rotatie):
//   - private key: ~/.mindgit-agent-signing/private.pem (NOOIT committen)
//   - public key: in src/update/signing.js (DEFAULT_SIGNING_PUBKEY) zetten
//     en de publieke key eventueel toevoegen aan de release-documentatie.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const KEY_DIR = path.join(os.homedir(), '.mindgit-agent-signing');
const KEY_FILE = path.join(KEY_DIR, 'private.pem');

if (fs.existsSync(KEY_FILE) && !process.argv.includes('--force')) {
  process.stderr.write(`Sleutel bestaat al: ${KEY_FILE}\nGebruik --force om te overschrijven (bestaande agents updaten dan niet meer!).\n`);
  process.exit(1);
}

const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
fs.mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 });
fs.writeFileSync(KEY_FILE, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });

const pubB64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
process.stdout.write(
  `Nieuw Ed25519-sleutelpaar gegenereerd.\n` +
  `Private key: ${KEY_FILE}\n\n` +
  `Zet de publieke key in src/update/signing.js (DEFAULT_SIGNING_PUBKEY):\n\n` +
  `${pubB64}\n\n` +
  `Waarschuwing: WITHOUT de overeenkomstige private key kunnen agents geen\n` +
  `manifesten meer verifiëren. Deel de private key nooit.\n`
);
