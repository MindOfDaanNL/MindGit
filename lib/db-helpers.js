'use strict';

const pool = require('../db');

async function logSync(repoId, action, message) {
  try {
    await pool.query('INSERT INTO sync_logs (repo_id, action, message) VALUES (?, ?, ?)', [repoId, action, message]);
  } catch {
    // logging mag niet crashen
  }
}

async function columnExists(table, column) {
  try {
    const rows = await pool.query(
      'SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
      [table, column]
    );
    return rows && rows.length > 0;
  } catch {
    return false;
  }
}

module.exports = { logSync, columnExists };
