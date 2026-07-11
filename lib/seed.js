'use strict';

/**
 * Bij opstarten:
 *  1. Migreer bestaande plaintext GitHub tokens naar versleutelde tokens.
 *  2. Seed GITHUB_TOKEN / GITHUB_USER vanuit .env naar de settings-tabel,
 *     maar enkel wanneer ze nog niet in de DB staan (niet overschrijven).
 */

const { encrypt, isEncrypted } = require('./crypto');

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

async function seedSettingsFromEnv(pool) {
  await migratePlaintextToken(pool);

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

module.exports = { seedSettingsFromEnv };
