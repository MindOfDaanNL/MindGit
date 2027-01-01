'use strict';

require('dotenv').config();

const express = require('express');
const fs = require('fs');
const path = require('path');
const pool = require('../../db');
const { BROWSE_ROOTS, isWithinRoots } = require('../../lib/paths');
const {
  getRemoteShort,
  getRepoStatusAsync,
} = require('../../lib/git');
const {
  setUserGitHub,
  listAccountsMeta,
  getAccount,
  addAccount,
  updateAccount,
  deleteAccount,
  setDefaultAccount,
  getRepoToken,
  getGlobalSetting,
  setGlobalSetting,
} = require('../../lib/settings');
const { validateGitHubToken, getRateLimit } = require('../../lib/github-api');
const {
  registerLocalProject,
} = require('../../lib/projecten-registration');
const { langList, isSupportedLang, DEFAULT_LANG } = require('../../lib/i18n');
const {
  isRepoLocal,
} = require('../../lib/node-repo');
const { setUserTheme, THEMES } = require('../../lib/theme');
const {
  dispatchQueryToNode,
} = require('../../lib/sync-orchestrator');
const { requireAdmin } = require('../../lib/rbac');

const router = express.Router();

router.get('/accounts', async (req, res) => {
  try {
    const accounts = await listAccountsMeta(pool, req.session.user.id);
    // Rate-limit-status per account (het /rate_limit-einde telt niet mee in
    // de limiet zelf). Fouten zijn niet-fataal: simply geen badge tonen.
    const rateByAccount = new Map();
    await Promise.allSettled(accounts.map(async (acc) => {
      const full = await getAccount(pool, acc.id, req.session.user.id);
      const rl = await getRateLimit(full && full.token);
      if (rl) rateByAccount.set(acc.id, rl);
    }));
    res.render('accounts', { accounts, rateByAccount, csrfInput: '' });
  } catch (err) {
    console.error('Accounts page error:', err);
    req.flash('error', 'Kon accounts-pagina niet laden.');
    res.redirect('/repos/settings');
  }
});

router.get('/settings/notifications', async (req, res) => {
  const accounts = await listAccountsMeta(pool, req.session.user.id);
  const [user] = await pool.query('SELECT github_user, language FROM users WHERE id = ?', [req.session.user.id]);
  const currentLang = isSupportedLang(user && user.language) ? user.language : DEFAULT_LANG;
  const { getGlobalSetting } = require('../../lib/settings');
  const discordUrl = await getGlobalSetting(pool, 'NOTIFY_DISCORD_URL') || '';
  const { listWebhooks, EVENTS: webhookEventList } = require('../../lib/notification-webhooks');
  let webhooks = [];
  try {
    webhooks = await listWebhooks(pool);
  } catch {
    // Tabel nog niet aangemaakt (allereerste start): toon lege lijst.
  }
  res.render('notifications', {
    accounts, githubUser: user ? user.github_user : '', langList, currentLang,
    discordUrl, webhooks, webhookEvents: webhookEventList,
  });
});

router.post('/settings/notifications', requireAdmin, async (req, res) => {
  const { discordUrl } = req.body;
  const { setGlobalSetting } = require('../../lib/settings');
  try {
    await setGlobalSetting(pool, 'NOTIFY_DISCORD_URL', discordUrl || '');
    req.flash('success', 'Notificatie-instellingen opgeslagen.');
  } catch (err) {
    req.flash('error', 'Opslaan mislukt.');
  }
  res.redirect('/repos/settings/notifications');
});

// --- Webhook-notificaties: meerdere webhooks per event-type ---------------

const notificationWebhooks = require('../../lib/notification-webhooks');

function parseEventInput(input) {
  const list = input === undefined ? [] : (Array.isArray(input) ? input : [input]);
  const cleaned = list
    .map((e) => String(e || '').trim())
    .filter((e) => notificationWebhooks.isValidEventKey(e));
  return [...new Set(cleaned)];
}

function parseWebhookUrl(url) {
  const clean = String(url || '').trim();
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    return clean;
  } catch {
    return null;
  }
}

router.post('/settings/notifications/webhooks/add', requireAdmin, async (req, res) => {
  const label = String(req.body.label || '').trim();
  const url = parseWebhookUrl(req.body.url);
  if (!label || !url) {
    req.flash('error', 'Naam en een geldige (http/https) webhook-URL zijn verplicht.');
    return res.redirect('/repos/settings/notifications');
  }
  try {
    await notificationWebhooks.addWebhook(pool, {
      label,
      url,
      events: parseEventInput(req.body.events),
      active: req.body.active === undefined ? true : req.body.active === 'on',
    });
    req.flash('success', 'Webhook toegevoegd.');
  } catch (err) {
    req.flash('error', 'Webhook toevoegen mislukt.');
  }
  res.redirect('/repos/settings/notifications');
});

router.post('/settings/notifications/webhooks/:id/edit', requireAdmin, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = Number.isSafeInteger(id) ? await notificationWebhooks.getWebhook(pool, id) : null;
  if (!existing) {
    req.flash('error', 'Webhook niet gevonden.');
    return res.redirect('/repos/settings/notifications');
  }
  const fields = {};
  const label = String(req.body.label || '').trim();
  if (label) fields.label = label;
  if (req.body.url !== undefined && String(req.body.url).trim() !== '') {
    const url = parseWebhookUrl(req.body.url);
    if (!url) {
      req.flash('error', 'De opgegeven webhook-URL is niet geldig.');
      return res.redirect('/repos/settings/notifications');
    }
    fields.url = url;
  }
  if (req.body.events !== undefined) fields.events = parseEventInput(req.body.events);
  if (req.body.active === '1' || req.body.active === '0') fields.active = req.body.active === '1';

  try {
    await notificationWebhooks.updateWebhook(pool, id, fields);
    req.flash('success', 'Webhook bijgewerkt.');
  } catch (err) {
    req.flash('error', 'Webhook bijwerken mislukt.');
  }
  res.redirect('/repos/settings/notifications');
});

router.post('/settings/notifications/webhooks/:id/delete', requireAdmin, async (req, res) => {
  try {
    const removed = await notificationWebhooks.deleteWebhook(pool, parseInt(req.params.id, 10));
    req.flash(removed ? 'success' : 'error', removed ? 'Webhook verwijderd.' : 'Webhook niet gevonden.');
  } catch (err) {
    req.flash('error', 'Webhook verwijderen mislukt.');
  }
  res.redirect('/repos/settings/notifications');
});

router.post('/settings/notifications/webhooks/:id/test', requireAdmin, async (req, res) => {
  try {
    const webhook = await notificationWebhooks.getWebhook(pool, parseInt(req.params.id, 10));
    if (!webhook) {
      req.flash('error', 'Webhook niet gevonden.');
      return res.redirect('/repos/settings/notifications');
    }
    const { sendWebhook, buildDiscordEmbed } = require('../../lib/notify');
    const ok = await sendWebhook(notificationWebhooks.webhookUrl(webhook), buildDiscordEmbed('test', {
      repoName: 'Test-Repository',
      details: 'Dit is een testmelding van MindGit — als je dit ziet werkt deze webhook.',
    }));
    req.flash(ok ? 'success' : 'error', ok ? 'Testmelding verzonden.' : 'Testmelding mislukt — controleer de webhook-URL.');
  } catch (err) {
    req.flash('error', 'Testmelding mislukt.');
  }
  res.redirect('/repos/settings/notifications');
});

router.get('/watch', async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.session.user.id]);
    const enriched = await Promise.allSettled(repos.map(async (r) => {
      try {
        const { token } = await getRepoToken(pool, r);
        const st = await getRepoStatusAsync(r.path, token);
        return { ...r, ...st };
      } catch (e) {
        // Repo met error, retourneer minimaal basisgegevens
        return { ...r, status: 'error', color: 'red', changes: 0, behindCount: 0, aheadCount: 0 };
      }
    }));
    // Filter alleen succesvolle resultaten
    const successRepos = enriched
      .filter(result => result.status === 'fulfilled')
      .map(result => result.value);
    res.render('watch', { repos: successRepos });
  } catch (err) {
    req.flash('error', 'Kon de watch-pagina niet laden.');
    res.render('watch', { repos: [] });
  }
});

// --- Instellingen: accounts CRUD -----------------------------------------

router.get('/settings', async (req, res) => {
  const accounts = await listAccountsMeta(pool, req.session.user.id);
  const [user] = await pool.query('SELECT github_user, language, theme FROM users WHERE id = ?', [req.session.user.id]);
  const currentLang = isSupportedLang(user && user.language) ? user.language : DEFAULT_LANG;
  const currentTheme = (user && user.theme) || 'glacier';
  res.render('settings', {
    accounts,
    githubUser: user ? user.github_user : '',
    token: '',
    langList,
    currentLang,
    currentTheme,
    projectenEnabled: await getGlobalSetting(pool, 'PROJECTEN_ENABLED') === '1',
    availableThemes: THEMES,
  });
});

router.post('/settings/projecten', requireAdmin, async (req, res) => {
  await setGlobalSetting(pool, 'PROJECTEN_ENABLED', req.body.enabled === 'on' ? '1' : '0');
  req.flash('success', 'Projecten CLI-instelling voor de hoofdserver opgeslagen.');
  res.redirect('/repos/settings');
});

router.post('/projecten/:id/retry', async (req, res) => {
  const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
  if (!repo || !isRepoLocal(repo)) return res.status(404).send('Lokale repository niet gevonden.');
  const result = await registerLocalProject(pool, repo);
  req.flash(result.status === 'failed' || result.status === 'disabled' ? 'error' : 'success',
    result.status === 'failed' ? `Projecten CLI: ${result.error}` : result.status === 'disabled' ? 'Projecten CLI is uitgeschakeld.' : `Projecten CLI: ${result.status}`);
  res.redirect(`/repos/view/${repo.id}`);
});

router.post('/accounts/add', requireAdmin, async (req, res) => {
  const { label, githubUser, token, isDefault } = req.body;
  if (!label || !githubUser || !token) {
    req.flash('error', 'Label, GitHub gebruikersnaam en token zijn verplicht.');
    return res.redirect('/repos/settings');
  }
  // Token valideren bij GitHub voordat het account wordt opgeslagen:
  // een definitief ongeldig token (401/403) wordt geweigerd.
  const validation = await validateGitHubToken(token);
  if (!validation.ok && validation.reason === 'invalid') {
    req.flash('error', 'GitHub wees dit token af (ongeldig of verlopen). Account niet toegevoegd.');
    return res.redirect('/repos/settings');
  }
  try {
    await addAccount(pool, req.session.user.id, label, githubUser, token, isDefault === 'on');
    req.flash('success', validation.ok
      ? `Account "${label}" toegevoegd (geverifieerd als @${validation.login}).`
      : `Account "${label}" toegevoegd — let op: het token kon niet geverifieerd worden (GitHub niet bereikbaar?).`);
  } catch (err) {
    req.flash('error', 'Account toevoegen mislukt: ' + (err.message || 'onbekend'));
  }
  res.redirect('/repos/settings');
});

router.post('/accounts/:id/edit', requireAdmin, async (req, res) => {
  const { label, githubUser, token, isDefault } = req.body;
  try {
    // Alleen bij een nieuw token: valideren bij GitHub (401/403 = weigeren).
    if (token && token.length > 0) {
      const validation = await validateGitHubToken(token);
      if (!validation.ok && validation.reason === 'invalid') {
        req.flash('error', 'GitHub wees het nieuwe token af (ongeldig of verlopen). Account ongewijzigd.');
        return res.redirect('/repos/settings');
      }
    }
    const fields = {
      label: label !== undefined ? label : undefined,
      githubUser: githubUser !== undefined ? githubUser : undefined,
      token: token && token.length > 0 ? token : undefined,
      isDefault: isDefault === 'on',
    };
    await updateAccount(pool, parseInt(req.params.id, 10), req.session.user.id, fields);
    req.flash('success', 'Account bijgewerkt.');
  } catch (err) {
    req.flash('error', 'Account bijwerken mislukt: ' + (err.message || 'onbekend'));
  }
  res.redirect('/repos/settings');
});

router.post('/accounts/:id/delete', requireAdmin, async (req, res) => {
  try {
    const ok = await deleteAccount(pool, parseInt(req.params.id, 10), req.session.user.id);
    req.flash(ok ? 'success' : 'error', ok ? 'Account verwijderd.' : 'Account niet gevonden.');
  } catch (err) {
    req.flash('error', 'Account verwijderen mislukt.');
  }
  res.redirect('/repos/settings');
});

router.post('/accounts/:id/default', requireAdmin, async (req, res) => {
  try {
    await setDefaultAccount(pool, parseInt(req.params.id, 10), req.session.user.id);
    req.flash('success', 'Default account gewijzigd.');
  } catch (err) {
    req.flash('error', 'Kon default account niet wijzigen.');
  }
  res.redirect('/repos/settings');
});

// Language preference
router.post('/settings/language', async (req, res) => {
  const { language } = req.body;
  const lang = isSupportedLang(language) ? language : DEFAULT_LANG;
  try {
    await pool.query('UPDATE users SET language = ? WHERE id = ?', [lang, req.session.user.id]);
    if (req.session.user) req.session.user.language = lang;
    req.flash('success', req.app.locals.t ? req.app.locals.t('language.saved') : 'Taalvoorkeur opgeslagen.');
    res.redirect('/repos/settings');
  } catch (err) {
    req.flash('error', 'Opslaan mislukt.');
    res.redirect('/repos/settings');
  }
});

router.post('/settings/theme', async (req, res) => {
  const { theme } = req.body;
  const selectedTheme = THEMES.includes(theme) ? theme : 'glacier';
  try {
    await setUserTheme(pool, req.session.user.id, selectedTheme);
    res.cookie('mindgit_theme', selectedTheme, {
      httpOnly: false,
      sameSite: 'lax',
      maxAge: 365 * 24 * 60 * 60 * 1000,
    });
    req.flash('success', 'Thema opgeslagen.');
  } catch (err) {
    req.flash('error', 'Opslaan mislukt.');
  }
  res.redirect('/repos/settings');
});

// Legacy single-token endpoint (backwards compatible, schrijft naar users tabel)
router.post('/settings', requireAdmin, async (req, res) => {
  const { token, githubUser } = req.body;
  try {
    await setUserGitHub(pool, req.session.user.id, token, githubUser);
    req.flash('success', 'Instellingen opgeslagen.');
  } catch (err) {
    req.flash('error', 'Opslaan mislukt.');
  }
  res.redirect('/repos/settings');
});

// File browser met whitelist
router.get('/browse', (req, res) => {
  let base = (req.query.path || BROWSE_ROOTS[0] || '/home').replace(/\/+$/, '') || '/';

  try { base = require('../../lib/paths').safeResolve(base); } catch { base = BROWSE_ROOTS[0] || '/'; }

  if (!isWithinRoots(base, BROWSE_ROOTS)) {
    return res.status(403).json({
      path: base,
      parent: null,
      entries: [],
      error: 'Toegang geweigerd: pad buiten toegestane mappen.',
    });
  }

  if (!fs.existsSync(base)) {
    return res.json({ path: base, parent: path.dirname(base), entries: [], error: 'Path does not exist' });
  }

  const stat = fs.statSync(base);
  if (!stat.isDirectory()) {
    return res.json({ path: base, parent: path.dirname(base), entries: [], error: 'Not a directory' });
  }

  try {
    const all = fs.readdirSync(base, { withFileTypes: true });
    const dirs = [];
    const files = [];

    for (const entry of all) {
      if (entry.name.startsWith('.') && entry.name !== '.git') continue;
      const full = path.join(base, entry.name);
      try {
        const s = fs.statSync(full);
        if (s.isDirectory()) {
          const hasGit = fs.existsSync(path.join(full, '.git'));
          const dirEntry = { name: entry.name, type: 'dir', path: full, hasGit };
          if (hasGit) dirEntry.remote = getRemoteShort(full) || '';
          dirs.push(dirEntry);
        } else {
          files.push({ name: entry.name, type: 'file', path: full });
        }
      } catch {
        // Sla items over die tijdens het browsen verdwijnen of onleesbaar zijn.
      }
    }

    dirs.sort((a, b) => a.name.localeCompare(b.name));
    files.sort((a, b) => a.name.localeCompare(b.name));

    const entries = [...dirs, ...files];
    const parentPath = base === '/' ? null : path.dirname(base);
    const parent = parentPath && isWithinRoots(parentPath, BROWSE_ROOTS) ? parentPath : null;

    res.json({ path: base, parent, entries, roots: BROWSE_ROOTS });
  } catch (err) {
    res.json({ path: base, parent: null, entries: [], error: 'Kon map niet lezen.' });
  }
});

// Bestandssysteem browse op een agent (voor het aanmaken van repo's op die node)
router.get('/nodes/:id/browse', async (req, res) => {
  try {
    const [node] = await pool.query('SELECT * FROM nodes WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!node) return res.status(404).json({ error: 'Node niet gevonden.' });
    if (node.status !== 'online') return res.status(409).json({ error: 'Node is offline.' });

    const { MessageType, createBrowsePayload } = require('../../agent/lib/agent-protocol');
    const result = await dispatchQueryToNode(node.id, MessageType.BROWSE_DIR, { ...createBrowsePayload(req.query.path || ''), base: node.default_path || '' }, 8000);
    if (!result.success) return res.status(502).json({ error: result.error || 'Node niet bereikbaar.' });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Browse mislukt.' });
  }
});

// --- Webhook beheer --------------------------------------------------------

router.get('/settings/webhooks', async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.session.user.id]);
    const host = req.headers.host || 'localhost:' + (process.env.PORT || '3050');
    const webhookUrl = `${req.protocol}://${host}/api/webhook/github`;
    res.render('webhooks', { repos, webhookUrl });
  } catch (err) {
    console.error('Webhooks error:', err);
    res.render('webhooks', { repos: [], webhookUrl: '' });
  }
});

module.exports = router;
