'use strict';

const pool = require('../db');

async function logSync(repoId, action, message) {
  try {
    await pool.query('INSERT INTO sync_logs (repo_id, action, message) VALUES (?, ?, ?)', [repoId, action, message]);
  } catch (err) {
    console.error('Failed to log sync:', err);
  }
}

async function columnExists(table, column) {
  try {
    const rows = await pool.query(
      'SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
      [table, column]
    );
    return rows && rows.length > 0;
  } catch (err) {
    console.error('Failed to check column exists:', err);
    return false;
  }
}

async function ensureApiTokenTable() {
  await pool.query(`CREATE TABLE IF NOT EXISTS api_tokens (
    token_hash CHAR(64) NOT NULL PRIMARY KEY,
    user_id INT NOT NULL,
    expires_at BIGINT NULL DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    KEY idx_api_tokens_user (user_id)
  )`);

  // Migratie voor bestaande installs: voeg de expires_at-kolom toe indien nodig
  if (!(await columnExists('api_tokens', 'expires_at'))) {
    await pool.query('ALTER TABLE api_tokens ADD COLUMN expires_at BIGINT NULL DEFAULT NULL');
  }
}

// Verwijder vervallen API-tokens.
async function cleanupApiTokens() {
  await pool.query('DELETE FROM api_tokens WHERE expires_at IS NOT NULL AND expires_at < ?', [Date.now()]);
}

// Verwijder oude sync_logs-rijen ouder dan de ingestelde retentie (default 90 dagen).
const { SYNC_LOG_RETENTION_DAYS } = require('./constants');
async function cleanupOldSyncLogs() {
  const days = parseInt(SYNC_LOG_RETENTION_DAYS, 10);
  if (!days || days <= 0) return;
  await pool.query(
    'DELETE FROM sync_logs WHERE created_at < (NOW() - INTERVAL ? DAY)',
    [days]
  );
}

// notification_webhooks: tabel + legacy-migratie. Bestaande installs met een
// NOTIFY_DISCORD_URL-setting krijgen daarvan één webhook-rij ("Legacy") met
// de oude gedraging (alleen mislukkingen + conflicten).
async function ensureNotificationWebhookTable() {
  await pool.query(`CREATE TABLE IF NOT EXISTS notification_webhooks (
    id INT AUTO_INCREMENT PRIMARY KEY,
    label VARCHAR(100) NOT NULL,
    url_encrypted TEXT NOT NULL,
    events JSON NOT NULL,
    active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`);

  const rows = await pool.query('SELECT COUNT(*) AS n FROM notification_webhooks');
  if (rows && rows[0] && Number(rows[0].n) === 0) {
    const { getGlobalSetting } = require('./settings');
    const { encrypt } = require('./crypto');
    const legacyUrl = await getGlobalSetting(pool, 'NOTIFY_DISCORD_URL');
    if (legacyUrl) {
      await pool.query(
        'INSERT INTO notification_webhooks (label, url_encrypted, events, active) VALUES (?, ?, ?, 1)',
        ['Legacy (algemeen)', encrypt(legacyUrl), JSON.stringify(['sync_failed', 'conflict'])]
      );
      console.warn('[NOTIFY] Legacy Discord-URL gemigreerd naar notification_webhooks (zie Settings > Notificaties).');
    }
  }
}

module.exports = { logSync, columnExists, cleanupApiTokens, cleanupOldSyncLogs, ensureApiTokenTable, ensureNotificationWebhookTable };
