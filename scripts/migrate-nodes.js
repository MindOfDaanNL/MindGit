'use strict';

require('dotenv').config();
const pool = require('../db');
const { columnExists } = require('../lib/db-helpers');

async function tableExists(tableName) {
  const rows = await pool.query(
    'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
    [tableName]
  );
  return rows && rows.length > 0;
}

async function run() {
  try {
    console.log('[MIGRATIE] Start node/agent tabellen migratie...');

    // nodes tabel
    if (!(await tableExists('nodes'))) {
      await pool.query(`
        CREATE TABLE nodes (
          id INT AUTO_INCREMENT PRIMARY KEY,
          user_id INT NOT NULL,
          name VARCHAR(100) NOT NULL,
          node_key_hash CHAR(64) NOT NULL UNIQUE,
          platform ENUM('windows','linux','macos','unknown') DEFAULT 'unknown',
          git_version VARCHAR(50) DEFAULT '',
          capabilities JSON,
          last_seen TIMESTAMP NULL,
          status ENUM('online','offline','stale') DEFAULT 'offline',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          KEY idx_nodes_user (user_id),
          KEY idx_nodes_status (status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      console.log('[MIGRATIE] Tabel nodes aangemaakt.');
    } else {
      console.log('[MIGRATIE] Tabel nodes bestond al.');
    }

    // node_repos tabel
    if (!(await tableExists('node_repos'))) {
      await pool.query(`
        CREATE TABLE node_repos (
          node_id INT NOT NULL,
          repo_id INT NOT NULL,
          sync_direction ENUM('pull','push','bidirectional') DEFAULT 'bidirectional',
          auto_sync TINYINT(1) NOT NULL DEFAULT 0,
          last_synced TIMESTAMP NULL,
          last_status ENUM('success','failed','conflict','pending') DEFAULT 'pending',
          last_error TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (node_id, repo_id),
          FOREIGN KEY (node_id) REFERENCES nodes(id) ON DELETE CASCADE,
          FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE,
          KEY idx_node_repos_repo (repo_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      console.log('[MIGRATIE] Tabel node_repos aangemaakt.');
    } else {
      console.log('[MIGRATIE] Tabel node_repos bestond al.');
    }

    // node_sync_queue tabel
    if (!(await tableExists('node_sync_queue'))) {
      await pool.query(`
        CREATE TABLE node_sync_queue (
          id INT AUTO_INCREMENT PRIMARY KEY,
          node_id INT NOT NULL,
          repo_id INT NOT NULL,
          action ENUM('sync','pull','push','fetch') DEFAULT 'sync',
          commit_message VARCHAR(500),
          priority INT NOT NULL DEFAULT 5,
          status ENUM('queued','running','done','failed') DEFAULT 'queued',
          result JSON,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          started_at TIMESTAMP NULL,
          completed_at TIMESTAMP NULL,
          FOREIGN KEY (node_id) REFERENCES nodes(id) ON DELETE CASCADE,
          FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE,
          KEY idx_queue_node_status (node_id, status),
          KEY idx_queue_priority (priority, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
      console.log('[MIGRATIE] Tabel node_sync_queue aangemaakt.');
    } else {
      console.log('[MIGRATIE] Tabel node_sync_queue bestond al.');
    }

    console.log('[MIGRATIE] Voltooid.');
    process.exit(0);
  } catch (err) {
    console.error('Migratie fout:', err);
    process.exit(1);
  }
}

run();