#!/usr/bin/env node
'use strict';

const readline = require('readline');
require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });

const pool = require('../db');
const backup = require('../lib/backup');
const crypto = require('../lib/crypto');

function usage() {
  return `Gebruik:
  node scripts/backup-cli.js verify <bestandsnaam>
  node scripts/backup-cli.js restore <bestandsnaam>
  node scripts/backup-cli.js rotate

Optionele environment:
  BACKUP_DIR, DB_HOST, DB_USER, DB_PASSWORD, DB_NAME

Veilige procedures:
  restore maakt altijd eerst een backup van de huidige database.
  rotate vraagt eerst een backup te maken en vraagt daarna expliciet om bevestiging.
  draai de huidige service niet door terwijl een restore actief is.`;
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (answer) => { rl.close(); resolve(answer.trim()); }));
}

async function closePool() {
  if (pool && typeof pool.end === 'function') await pool.end();
}

async function verify(name) {
  if (!name) throw new Error('Geef een back-up naam op.');
  const result = await backup.validateBackup(name);
  for (const check of result.checks) {
    console.log(`${check.ok ? 'OK' : 'FAIL'}  ${check.label}${check.detail ? ` - ${check.detail}` : ''}`);
  }
  console.log(result.ok ? `VERIFIED ${name}  sha256=${result.sha256}` : `INVALID ${name}`);
  return result.ok ? 0 : 1;
}

async function restore(name) {
  if (!name) throw new Error('Geef een back-up naam op.');
  if (!backup.isSafeBackupName(name)) throw new Error('Ongeldige back-up naam.');

  const preflight = await backup.validateBackup(name);
  if (!preflight.ok) throw new Error('Restore afgebroken: de bron-back-up bestaat niet of is ongeldig.');

  const first = await ask('Maak eerst een extra backup van de huidige database? Typ JA om verder te gaan: ');
  if (first !== 'JA') throw new Error('Restore geannuleerd; er is geen database veranderd.');
  const safetyBackup = await backup.createBackup(pool);
  const safetyCheck = await backup.validateBackup(safetyBackup.name);
  if (!safetyCheck.ok) throw new Error('Restore afgebroken: de veiligheidsbackup kon niet worden geverifieerd.');

  const confirmation = await ask(`Typ exact RESTORE ${name} om de huidige database te vervangen: `);
  if (confirmation !== `RESTORE ${name}`) throw new Error('Restore geannuleerd; er is geen database veranderd.');

  const result = await backup.restoreBackup(pool, name, { confirmed: true });
  console.log(`RESTORE OK ${result.name} naar database ${result.database}`);
  console.log(`Veiligheidsbackup: ${safetyBackup.name}`);
  return 0;
}

async function rotate() {
  const oldKey = process.env.TOKEN_ENCRYPTION_KEY;
  const newKey = process.env.TOKEN_ENCRYPTION_KEY_NEW;
  if (!oldKey) throw new Error('TOKEN_ENCRYPTION_KEY ontbreekt.');
  crypto.parseKey(oldKey);
  if (!newKey) throw new Error('Stel eerst TOKEN_ENCRYPTION_KEY_NEW in op een nieuwe geldige 32-byte sleutel.');
  crypto.parseKey(newKey);

  const confirmationBackup = await ask('Typ JA nadat de huidige database en .env met de oude sleutel zijn gebackupt: ');
  if (confirmationBackup !== 'JA') throw new Error('Keyrotatie geannuleerd; er is geen data veranderd.');

  const preBackup = await backup.createBackup(pool);
  const preCheck = await backup.validateBackup(preBackup.name);
  if (!preCheck.ok) throw new Error('Keyrotatie afgebroken: pre-rotatie backup kon niet worden geverifieerd.');

  const confirmation = await ask('Typ exact ROTATE KEY om alle versleutelde waarden te hercoderen: ');
  if (confirmation !== 'ROTATE KEY') throw new Error('Keyrotatie geannuleerd; er is geen data veranderd.');

  const result = await crypto.rotateEncryptionKey(pool, oldKey, newKey);
  console.log(`ROTATION OK: ${result.reencrypted} versleutelde waarden gerecodeerd.`);
  console.log(`Pre-rotatie backup: ${preBackup.name}`);
  console.log('VOLGORDE: stop de app, zet TOKEN_ENCRYPTION_KEY op de nieuwe sleutel, verwijder TOKEN_ENCRYPTION_KEY_NEW, start de app opnieuw.');
  return 0;
}

async function main() {
  const [command, name] = process.argv.slice(2);
  if (!['verify', 'restore', 'rotate'].includes(command)) {
    console.log(usage());
    await closePool();
    process.exitCode = command ? 1 : 0;
    return;
  }
  let code = 0;
  if (command === 'verify') code = await verify(name);
  if (command === 'restore') code = await restore(name);
  if (command === 'rotate') code = await rotate();
  await closePool();
  process.exitCode = code;
}

main().catch(async (err) => {
  console.error(`Fout: ${err.message}`);
  await closePool();
  process.exitCode = 1;
});
