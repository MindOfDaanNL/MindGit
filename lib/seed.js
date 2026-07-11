'use strict';

/**
 * Bij opstarten:
 *  1. Migreer bestaande plaintext GitHub tokens naar versleutelde tokens.
 *  2. Voeg ontbrekende kolommen toe aan bestaande installaties (bv. users.language).
 *  3. Seed GITHUB_TOKEN / GITHUB_USER vanuit .env naar de settings-tabel,
 *     maar enkel wanneer ze nog niet in de DB staan (niet overschrijven).
 */

const { encrypt, isEncrypted } = require('./crypto');
const { DEFAULT_LANG, isSupportedLang } = require('./i18n');

async function migratePlaintextToken(pool) {
  try {
    const rows = await pool.query(
      "SELECT svalue FROM settings WHERE skey = 'token' AND svalue IS NOT NULL AND svalue != ''"
    );
    if (!rows || rows.length === 0) return;

    const value = rows[0].svalue;
    if (value && !isEncrypted(value)) {
      await pool.query("UPDATE settings SET svalue = ? WHERE skey = 'token'", [encrypt(value)]);
      // eslint-disable-next-line no-console
      console.log('[MIGRATIE] GitHub token in database is nu versleuteld.');
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('Kon plaintext token migratie niet uitvoeren:', e.message);
  }
}

async function columnExists(pool, table, column) {
  try {
    const rows = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column]
    );
    return rows && rows.length > 0;
  } catch (e) {
    return false;
  }
}

/**
 * Voeg users.language toe indien ontbrekend en vul ontbrekende waarden
 * met de standaardtaal (DEFAULT_LANG).
 */
async function migrateLanguageColumn(pool) {
  try {
    if (!(await columnExists(pool, 'users', 'language'))) {
      // Gebruik een letterlijke default-waarde (MariaDB ondersteunt geen
      // geparameteriseerde DEFAULT in ALTER TABLE).
      await pool.query("ALTER TABLE users ADD COLUMN language VARCHAR(5) NOT NULL DEFAULT 'nl'");
      // eslint-disable-next-line no-console
      console.log('[MIGRATIE] Kolom users.language toegevoegd (default: nl).');
    } else {
      // Zorg dat bestaande NULL/lege waarden een geldige default hebben
      await pool.query("UPDATE users SET language = 'nl' WHERE language IS NULL OR language = ''");
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('Kon users.language migratie niet uitvoeren:', e.message);
  }
}

async function seedSettingsFromEnv(pool) {
  await migratePlaintextToken(pool);
  await migrateLanguageColumn(pool);

  const seeds = [];
  if (process.env.GITHUB_TOKEN) seeds.push(['token', encrypt(process.env.GITHUB_TOKEN)]);
  if (process.env.GITHUB_USER) seeds.push(['githubUser', process.env.GITHUB_USER]);

  for (const [key, value] of seeds) {
    const rows = await pool.query('SELECT svalue FROM settings WHERE skey = ?', [key]);
    if (rows && rows.length > 0 && rows[0].svalue) continue; // bestaat al met een waarde
    await pool.query(
      'INSERT INTO settings (skey, svalue) VALUES (?, ?) ON DUPLICATE KEY UPDATE svalue=VALUES(svalue)',
      [key, value]
    );
  }
}

module.exports = { seedSettingsFromEnv, migrateLanguageColumn, columnExists };