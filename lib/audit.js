'use strict';

const pool = require('../db');

async function audit(req, action, options) {
  const opts = options || {};
  const user = req?.session?.user || req?.sessionUser || opts.user || null;
  const ip = req?.ip || req?.headers?.['x-forwarded-for'] || '';
  try {
    await pool.query(
      'INSERT INTO audit_logs (user_id, username, action, target_type, target_id, details, ip) VALUES (?, ?, ?, ?, ?, ?, ?) ',
      [user?.id || null, user?.username || opts.username || '', action,
       opts.targetType || '', opts.targetId == null ? '' : String(opts.targetId),
       JSON.stringify(opts.details || {}), String(ip).slice(0, 45)]
    );
  } catch (err) {
    console.error('[AUDIT] Kon auditregel niet schrijven:', err.message);
  }
}

async function listAudit(limit) {
  const safeLimit = Math.max(1, Math.min(parseInt(limit, 10) || 100, 500));
  return pool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?', [safeLimit]);
}

module.exports = { audit, listAudit };
