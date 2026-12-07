'use strict';

/**
 * Veilige encryptie/decryptie voor gevoelige waarden (zoals het GitHub token).
 * Gebruikt AES-256-GCM met een willekeurige IV per encryptie.
 *
 * Vereist TOKEN_ENCRYPTION_KEY in .env. Genereer een key met:
 *   node scripts/generate-key.js
 */

const crypto = require('crypto');

const ENCRYPTION_PREFIX = 'enc:';
const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;

function getKey() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error(
      'TOKEN_ENCRYPTION_KEY is niet ingesteld in .env. ' +
      'Genereer een key met: node scripts/generate-key.js'
    );
  }

  let key;
  if (raw.length === 64 && /^[0-9a-f]+$/i.test(raw)) {
    key = Buffer.from(raw, 'hex');
  } else if (raw.length === 44 && /^[A-Za-z0-9+/=]+$/.test(raw)) {
    key = Buffer.from(raw, 'base64');
  } else if (Buffer.byteLength(raw) === 32) {
    key = Buffer.from(raw, 'utf-8');
  } else {
    throw new Error(
      'TOKEN_ENCRYPTION_KEY moet een 32-byte key zijn (base64, hex of exact 32 tekens). ' +
      'Genereer een key met: node scripts/generate-key.js'
    );
  }

  if (key.length !== 32) {
    throw new Error(`TOKEN_ENCRYPTION_KEY moet 32 bytes zijn, nu ${key.length} bytes.`);
  }
  return key;
}

/**
 * Versleutel een plaintext string. Als de waarde al versleuteld is, wordt deze ongewijzigd teruggegeven.
 */
function encrypt(plaintext) {
  if (!plaintext) return plaintext;
  if (String(plaintext).startsWith(ENCRYPTION_PREFIX)) return plaintext;

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const result = Buffer.concat([iv, tag, encrypted]).toString('base64');
  return ENCRYPTION_PREFIX + result;
}

/**
 * Ontsleutel een ciphertext string. Legacy plaintext tokens worden transparant ondersteund.
 */
function decrypt(ciphertext) {
  if (!ciphertext) return ciphertext;
  if (!String(ciphertext).startsWith(ENCRYPTION_PREFIX)) {
    return ciphertext; // legacy plaintext
  }

  const data = Buffer.from(String(ciphertext).slice(ENCRYPTION_PREFIX.length), 'base64');
  if (data.length < IV_LENGTH + TAG_LENGTH) {
    throw new Error('Ongeldige encrypted token (te kort).');
  }

  const iv = data.subarray(0, IV_LENGTH);
  const tag = data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = data.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

function isEncrypted(ciphertext) {
  return String(ciphertext).startsWith(ENCRYPTION_PREFIX);
}

function parseKey(raw) {
  if (!raw) throw new Error('Een encryptiesleutel ontbreekt.');
  let key;
  if (raw.length === 64 && /^[0-9a-f]+$/i.test(raw)) {
    key = Buffer.from(raw, 'hex');
  } else if (raw.length === 44 && /^[A-Za-z0-9+/=]+$/.test(raw)) {
    key = Buffer.from(raw, 'base64');
  } else if (Buffer.byteLength(raw) === 32) {
    key = Buffer.from(raw, 'utf-8');
  } else {
    throw new Error('De encryptiesleutel moet een geldige 32-byte key zijn.');
  }
  if (key.length !== 32) throw new Error(`De encryptiesleutel moet 32 bytes zijn, nu ${key.length} bytes.`);
  return key;
}

function encryptWithKey(plaintext, rawKey) {
  if (!plaintext) return plaintext;
  if (String(plaintext).startsWith(ENCRYPTION_PREFIX)) {
    throw new Error('Een versleutelde waarde kan niet als plaintext opnieuw worden versleuteld.');
  }
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, parseKey(rawKey), iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ENCRYPTION_PREFIX + Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decryptWithKey(ciphertext, rawKey) {
  if (!ciphertext) return ciphertext;
  if (!String(ciphertext).startsWith(ENCRYPTION_PREFIX)) return ciphertext;
  const data = Buffer.from(String(ciphertext).slice(ENCRYPTION_PREFIX.length), 'base64');
  if (data.length < IV_LENGTH + TAG_LENGTH) throw new Error('Ongeldige encrypted token (te kort).');
  const iv = data.subarray(0, IV_LENGTH);
  const tag = data.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = data.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = crypto.createDecipheriv(ALGORITHM, parseKey(rawKey), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

async function rotateEncryptionKey(pool, oldKey, newKey) {
  parseKey(oldKey);
  parseKey(newKey);
  if (Buffer.compare(parseKey(oldKey), parseKey(newKey)) === 0) throw new Error('De oude en nieuwe sleutel zijn hetzelfde.');

  const sourceTables = [
    { table: 'users', column: 'github_token_encrypted' },
    { table: 'github_accounts', column: 'github_token_encrypted' },
  ];
  const replacements = [];

  for (const source of sourceTables) {
    let rows;
    try {
      rows = await pool.query(`SELECT id, ${source.column} AS encrypted FROM ${source.table} WHERE ${source.column} IS NOT NULL AND ${source.column} != ''`);
    } catch (err) {
      throw new Error(`Kan ${source.table}.${source.column} niet lezen: ${err.message}`);
    }
    for (const row of rows || []) {
      if (!isEncrypted(row.encrypted)) continue;
      const plaintext = decryptWithKey(row.encrypted, oldKey);
      replacements.push({ table: source.table, column: source.column, id: row.id, value: encryptWithKey(plaintext, newKey) });
    }
  }

  let settingsRows;
  try {
    settingsRows = await pool.query("SELECT skey, svalue FROM settings WHERE svalue IS NOT NULL AND svalue != ''");
  } catch (err) {
    throw new Error(`Kan settings niet lezen: ${err.message}`);
  }
  for (const row of settingsRows || []) {
    if (!isEncrypted(row.svalue)) continue;
    const plaintext = decryptWithKey(row.svalue, oldKey);
    replacements.push({ table: 'settings', column: 'svalue', id: row.skey, value: encryptWithKey(plaintext, newKey), keyColumn: 'skey' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const item of replacements) {
      if (item.keyColumn) {
        await conn.query(`UPDATE ${item.table} SET ${item.column}=? WHERE ${item.keyColumn}=?`, [item.value, item.id]);
      } else {
        await conn.query(`UPDATE ${item.table} SET ${item.column}=? WHERE id=?`, [item.value, item.id]);
      }
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return { reencrypted: replacements.length };
}

module.exports = { encrypt, decrypt, isEncrypted, getKey, parseKey, encryptWithKey, decryptWithKey, rotateEncryptionKey };
