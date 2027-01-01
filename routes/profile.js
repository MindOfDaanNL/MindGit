'use strict';

// Profiel-pagina: wachtwoord wijzigen (eerder alleen mogelijk via de database).

const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { audit } = require('../lib/audit');

const router = express.Router();

const MIN_PASSWORD_LENGTH = 8;

router.get('/profile', (req, res) => {
  res.render('profile', { csrfInput: '' });
});

router.post('/profile/password', async (req, res) => {
  const { currentPassword, newPassword, confirmPassword } = req.body;
  const userId = req.session.user.id;

  if (!currentPassword || !newPassword) {
    req.flash('error', 'Huidig en nieuw wachtwoord zijn verplicht.');
    return res.redirect('/repos/profile');
  }
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    req.flash('error', `Het nieuwe wachtwoord moet minimaal ${MIN_PASSWORD_LENGTH} tekens zijn.`);
    return res.redirect('/repos/profile');
  }
  if (newPassword !== confirmPassword) {
    req.flash('error', 'De nieuwe wachtwoorden komen niet overeen.');
    return res.redirect('/repos/profile');
  }

  try {
    const rows = await pool.query('SELECT password FROM users WHERE id = ?', [userId]);
    const user = rows && rows.length ? rows[0] : null;
    if (!user) {
      req.flash('error', 'Gebruiker niet gevonden.');
      return res.redirect('/login');
    }

    const currentOk = await bcrypt.compare(currentPassword, user.password);
    if (!currentOk) {
      await audit(req, 'user.password_change_failed', { targetType: 'user', targetId: userId });
      req.flash('error', 'Huidig wachtwoord is onjuist.');
      return res.redirect('/repos/profile');
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password = ? WHERE id = ?', [hash, userId]);
    await audit(req, 'user.password_changed', { targetType: 'user', targetId: userId });
    req.flash('success', 'Wachtwoord bijgewerkt.');
    res.redirect('/repos/profile');
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Password change error:', err);
    req.flash('error', 'Wachtwoord wijzigen mislukt.');
    res.redirect('/repos/profile');
  }
});

module.exports = router;
