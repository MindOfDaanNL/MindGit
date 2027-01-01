'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { DEFAULT_LANG, isSupportedLang } = require('../lib/i18n');
const { audit } = require('../lib/audit');
const { regenerateSession } = require('../lib/session');
const { verifySessionToken } = require('../lib/csrf');

const router = express.Router();
const { version: appVersion } = require('../package.json');

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/repos');
  res.render('login', {
    returnTo: typeof req.session.returnTo === 'string' ? req.session.returnTo : '',
    version: appVersion,
  });
});

router.post('/login', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    req.flash('error', 'Vul gebruikersnaam en wachtwoord in.');
    return res.redirect('/login');
  }

  try {
    const rows = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
    const user = rows && rows.length ? rows[0] : null;

    // Timing veilig: altijd hash vergelijken om username enumeration tegen te gaan
    const dummyHash = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8.5z6J1l4n9QjQ4nQ4nQ4nQ4nQ4nQ';
    const valid = user ? await bcrypt.compare(password, user.password) : await bcrypt.compare(password, dummyHash);

    if (!user || !valid) {
      await audit(req, 'auth.login_failed', { username, details: { username } });
      req.flash('error', 'Ongeldige inloggegevens.');
      return res.redirect('/login');
    }

    await regenerateSession(req);
    req.session.user = {
      id: user.id,
      username: user.username,
      language: isSupportedLang(user.language) ? user.language : DEFAULT_LANG,
      role: user.role === 'admin' ? 'admin' : 'user',
    };
    await audit(req, 'auth.login_success', { details: { role: req.session.user.role } });
    req.flash('success', 'Welkom terug, ' + user.username + '!');

    const postedReturnTo = typeof req.body.returnTo === 'string' ? req.body.returnTo : '';
    const storedReturnTo = typeof req.session.returnTo === 'string' ? req.session.returnTo : '';
    const returnTo = postedReturnTo || storedReturnTo;
    delete req.session.returnTo;

    if (returnTo.startsWith('/') && !returnTo.startsWith('//') && !/^\/login(?:[/?]|$)/.test(returnTo) && !/^\/logout(?:[/?]|$)/.test(returnTo)) {
      return res.redirect(returnTo);
    }
    res.redirect('/repos');
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Login error:', err);
    req.flash('error', 'Er ging iets mis bij het inloggen. Probeer het later opnieuw.');
    res.redirect('/login');
  }
});

router.get('/logout', async (req, res) => {
  // Logout vergt een geldig CSRF-token in de query: voorkomt dat een
  // derde-site de gebruiker kan uitloggen (CSRF-logout).
  if (!verifySessionToken(req, req.query.token)) {
    req.flash('error', 'Logout vereist een geldig verzoek. Gebruik de logout-knop in het dashboard.');
    return res.redirect('/login');
  }
  await audit(req, 'auth.logout', { details: {} });
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.redirect('/login');
  });
});

module.exports = router;
