'use strict';

const { encrypt, isEncrypted } = require('./crypto');
const { DEFAULT_LANG, isSupportedLang } = require('./i18n');
const { columnExists } = require('./db-helpers');
const { migrateNodeTables } = require('./migrate-nodes');
const { migrateFeatureTables } = require('./migrate-features');

async function migratePlaintextToken(pool) {
  try {
    const rows = await pool.query(
      "SELECT svalue FROM settings WHERE skey = 'token' AND svalue IS NOT NULL AND svalue != ''"
    );
    if (!rows || rows.length === 0) return;

    const value = rows[0].svalue;
    if (value && !isEncrypted(value)) {
      await pool.query("UPDATE settings SET svalue = ? WHERE skey = 'token'", [encrypt(value)]);
      console.log('[MIGRATIE] GitHub token in database is nu versleuteld.');
    }
  } catch (e) {
    throw new Error(`Kon plaintext token migratie niet uitvoeren: ${e.message}`);
  }
}

async function migrateLanguageColumn(pool) {
  if (!(await columnExists('users', 'language'))) {
    await pool.query("ALTER TABLE users ADD COLUMN language VARCHAR(5) NOT NULL DEFAULT 'nl'");
    console.log('[MIGRATIE] Kolom users.language toegevoegd (default: nl).');
  } else {
    await pool.query("UPDATE users SET language = 'nl' WHERE language IS NULL OR language = ''");
  }
}

async function migrateThemeColumn(pool) {
  if (!(await columnExists('users', 'theme'))) {
    await pool.query("ALTER TABLE users ADD COLUMN theme VARCHAR(20) NOT NULL DEFAULT 'glacier'");
    console.log('[MIGRATIE] Kolom users.theme toegevoegd (default: glacier).');
  } else {
    const result = await pool.query("UPDATE users SET theme = 'glacier' WHERE theme = 'light'");
    if (result.affectedRows > 0) {
      console.log(`[MIGRATIE] ${result.affectedRows} gebruiker(s) met 'light' theme geconverteerd naar 'glacier'.`);
    }
  }
}

async function migrateRoleAndAudit(pool) {
  if (!(await columnExists('users', 'role'))) {
    await pool.query("ALTER TABLE users ADD COLUMN role ENUM('admin','user') NOT NULL DEFAULT 'admin' AFTER theme");
  } else {
    await pool.query("UPDATE users SET role = 'admin' WHERE role IS NULL OR role = ''");
  }

  await pool.query(`CREATE TABLE IF NOT EXISTS audit_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    username VARCHAR(50) DEFAULT '',
    action VARCHAR(100) NOT NULL,
    target_type VARCHAR(50) DEFAULT '',
    target_id VARCHAR(100) DEFAULT '',
    details JSON NULL,
    ip VARCHAR(45) DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    KEY idx_audit_created (created_at DESC),
    KEY idx_audit_action (action),
    KEY idx_audit_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
}

async function ensurePerformanceIndexes(pool) {
  const indexes = [
    ['repos', 'idx_repos_user_group_name', 'CREATE INDEX idx_repos_user_group_name ON repos (user_id, group_name, name)'],
    ['sync_logs', 'idx_sync_logs_repo_created', 'CREATE INDEX idx_sync_logs_repo_created ON sync_logs (repo_id, created_at DESC)'],
  ];

  for (const [table, indexName, sql] of indexes) {
    try {
      const rows = await pool.query(
        'SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1',
        [table, indexName]
      );
      if (!rows || rows.length === 0) {
        await pool.query(sql);
        console.log(`[MIGRATIE] Performance-index ${indexName} toegevoegd.`);
      }
    } catch (e) {
      throw new Error(`Kon index ${indexName} niet controleren/toevoegen: ${e.message}`);
    }
  }
}

async function seedSettingsFromEnv(pool) {
  await migratePlaintextToken(pool);
  await migrateLanguageColumn(pool);
  await migrateThemeColumn(pool);
  await migrateRoleAndAudit(pool);
  await ensurePerformanceIndexes(pool);

  // Nodes/agents tabellen aanmaken als ze ontbreken (idempotent)
  await migrateNodeTables(pool);

  // Favorieten, tags, opgeslagen filters en push-subscriptions
  await migrateFeatureTables(pool);

  const seeds = [];
  if (process.env.GITHUB_TOKEN) seeds.push(['token', encrypt(process.env.GITHUB_TOKEN)]);
  if (process.env.GITHUB_USER) seeds.push(['githubUser', process.env.GITHUB_USER]);

  for (const [key, value] of seeds) {
    const rows = await pool.query('SELECT svalue FROM settings WHERE skey = ?', [key]);
    if (rows && rows.length > 0 && rows[0].svalue) continue;
    await pool.query(
      'INSERT INTO settings (skey, svalue) VALUES (?, ?) ON DUPLICATE KEY UPDATE svalue=VALUES(svalue)',
      [key, value]
    );
  }
}

module.exports = { seedSettingsFromEnv, migrateLanguageColumn, migrateThemeColumn, columnExists };
