'use strict';

function roleOf(user) {
  return user && user.role === 'admin' ? 'admin' : 'user';
}

function requireAdmin(req, res, next) {
  if (roleOf(req.session?.user || req.sessionUser) !== 'admin') {
    if (req.accepts(['html', 'json']) === 'json') {
      return res.status(403).json({ success: false, error: 'Alleen beheerders mogen deze actie uitvoeren.', code: 'FORBIDDEN' });
    }
    req.flash?.('error', 'Alleen beheerders mogen deze actie uitvoeren.');
    return res.redirect('/repos');
  }
  next();
}

async function loadSessionRole(req) {
  if (!req.session?.user) return null;
  const pool = require('../db');
  const rows = await pool.query('SELECT role FROM users WHERE id = ?', [req.session.user.id]);
  const role = rows && rows[0] ? rows[0].role : 'user';
  req.session.user.role = roleOf({ role });
  return req.session.user.role;
}

module.exports = { roleOf, requireAdmin, loadSessionRole };
