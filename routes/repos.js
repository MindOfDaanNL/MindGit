'use strict';

require('dotenv').config();

const express = require('express');
const fs = require('fs');
const path = require('path');
const https = require('https');
const pool = require('../db');
const { BROWSE_ROOTS, isWithinRoots } = require('../lib/paths');
const {
  git,
  isGitRepo,
  getBranch,
  hasUncommittedChanges,
  getRepoStatus,
  getRepoData,
  syncRepo,
} = require('../lib/git');
const {
  getUserGitHub,
  setUserGitHub,
  listAccountsMeta,
  listAccountsFull,
  getAccount,
  getDefaultAccount,
  addAccount,
  updateAccount,
  deleteAccount,
  setDefaultAccount,
  getRepoToken,
  detectAccountForRemote,
} = require('../lib/settings');
const { langList, isSupportedLang, DEFAULT_LANG } = require('../lib/i18n');
const { sendNotification } = require('../lib/notify');

const router = express.Router();

const GITHUB_API = 'https://api.github.com';

function apiRequest(method, endpoint, token, data) {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, GITHUB_API);
    const options = {
      hostname: url.hostname,
      path: url.pathname + url.search,
      method,
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'MindFramework-GitHub-Manager',
        'Content-Type': 'application/json',
      },
    };

    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(json);
          else reject(new Error(json.message || `HTTP ${res.statusCode}`));
        } catch {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(body);
          else reject(new Error(`HTTP ${res.statusCode}`));
        }
      });
    });

    req.on('error', reject);
    if (data) req.write(JSON.stringify(data));
    req.end();
  });
}

async function logSync(repoId, action, message) {
  try {
    await pool.query('INSERT INTO sync_logs (repo_id, action, message) VALUES (?, ?, ?)', [repoId, action, message]);
  } catch {
    // logging mag niet crashen
  }
}

// --- Routes ---------------------------------------------------------------

router.get('/', async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.session.user.id]);
    const accounts = await listAccountsMeta(pool, req.session.user.id);
    const accountById = new Map(accounts.map((a) => [a.id, a]));

    const enriched = [];
    for (const r of repos) {
      const { token } = await getRepoToken(pool, r);
      const st = getRepoStatus(r.path, token);
      const account = r.account_id ? accountById.get(r.account_id) : null;
      enriched.push({ ...r, ...st, account });
    }
    res.render('dashboard', { repos: enriched, token: '', accounts });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Dashboard error:', err);
    res.render('dashboard', { repos: [], token: '', accounts: [] });
  }
});

router.get('/create', async (req, res) => {
  const accounts = await listAccountsMeta(pool, req.session.user.id);
  res.render('create-repo', { accounts });
});

router.post('/create', async (req, res) => {
  const { repoName, description, isPrivate, localPath, groupName, accountId } = req.body;

  if (!repoName || !localPath) {
    req.flash('error', 'Repository naam en lokaal pad zijn verplicht.');
    return res.redirect('/repos/create');
  }

  if (!isWithinRoots(path.resolve(localPath), BROWSE_ROOTS)) {
    req.flash('error', 'Het opgegeven pad valt buiten de toegestane mappen.');
    return res.redirect('/repos/create');
  }

  try {
    let token, githubUser, account_id_for_repo = null;

    if (accountId) {
      const acc = await getAccount(pool, parseInt(accountId, 10), req.session.user.id);
      if (!acc || !acc.token) {
        req.flash('error', 'Geselecteerd GitHub account is ongeldig of heeft geen token.');
        return res.redirect('/repos/create');
      }
      token = acc.token;
      githubUser = acc.githubUser;
      account_id_for_repo = acc.id;
    } else {
      const def = await getDefaultAccount(pool, req.session.user.id);
      if (def) {
        token = def.token;
        githubUser = def.githubUser;
        account_id_for_repo = def.id;
      } else {
        const legacy = await getUserGitHub(pool, req.session.user.id);
        token = legacy.token;
        githubUser = legacy.githubUser;
      }
    }

    if (!token || !githubUser) {
      req.flash('error', 'Stel eerst een GitHub account in via Instellingen.');
      return res.redirect('/repos/settings');
    }

    const created = await apiRequest('POST', '/user/repos', token, {
      name: repoName,
      description: description || `Repo: ${repoName}`,
      private: isPrivate === 'on',
    });

    const absolutePath = path.resolve(path.join(localPath, repoName));
    if (!isWithinRoots(absolutePath, BROWSE_ROOTS)) {
      req.flash('error', 'Doelpad valt buiten de toegestane mappen.');
      return res.redirect('/repos/create');
    }

    if (!fs.existsSync(absolutePath)) {
      fs.mkdirSync(absolutePath, { recursive: true });
    }

    const remoteUrl = `https://github.com/${githubUser}/${repoName}.git`;

    if (!isGitRepo(absolutePath)) {
      git('init', absolutePath);
      git(['config', 'user.email', 'mindframework@auto.sync'], absolutePath);
      git(['config', 'user.name', 'MindFramework Auto-Sync'], absolutePath);
      git(['remote', 'add', 'origin', remoteUrl], absolutePath);

      const files = fs.readdirSync(absolutePath).filter((f) => !f.startsWith('.'));
      if (files.length > 0) {
        git('add -A', absolutePath);
        git(['commit', '-m', 'Initial commit'], absolutePath);
      } else {
        fs.writeFileSync(path.join(absolutePath, 'README.md'), `# ${repoName}\n\n${description || ''}\n`);
        git('add -A', absolutePath);
        git(['commit', '-m', 'Initial commit'], absolutePath);
      }
    } else {
      const existing = git('remote get-url origin', absolutePath);
      if (!existing || !existing.includes('github.com')) {
        if (existing) git('remote remove origin', absolutePath);
        git(['remote', 'add', 'origin', remoteUrl], absolutePath);
      }
    }

    const branch = getBranch(absolutePath);
    git(['push', '-u', 'origin', branch], absolutePath, 30000, { token });

    await pool.query(
      'INSERT INTO repos (user_id, account_id, name, path, remote, group_name) VALUES (?, ?, ?, ?, ?, ?)',
      [req.session.user.id, account_id_for_repo, repoName, absolutePath, `${githubUser}/${repoName}`, groupName || '']
    );

    req.flash('success', `Repository "${repoName}" aangemaakt en gesynct!`);
    res.redirect('/repos');
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Create repo error:', err);
    req.flash('error', 'Fout bij aanmaken. Controleer je instellingen en probeer opnieuw.');
    res.redirect('/repos/create');
  }
});

router.get('/add', async (req, res) => {
  const accounts = await listAccountsMeta(pool, req.session.user.id);
  res.render('add-repo', { accounts });
});

router.post('/add', async (req, res) => {
  const { name, localPath, remote, groupName, accountId } = req.body;

  if (!name || !localPath) {
    req.flash('error', 'Naam en pad zijn verplicht.');
    return res.redirect('/repos/add');
  }

  try {
    const absolutePath = path.resolve(localPath);

    if (!isWithinRoots(absolutePath, BROWSE_ROOTS)) {
      req.flash('error', 'Pad valt buiten de toegestane mappen.');
      return res.redirect('/repos/add');
    }

    if (!fs.existsSync(absolutePath)) {
      req.flash('error', 'Pad bestaat niet.');
      return res.redirect('/repos/add');
    }

    if (!isGitRepo(absolutePath)) {
      git('init', absolutePath);
      git(['config', 'user.email', 'mindframework@auto.sync'], absolutePath);
      git(['config', 'user.name', 'MindFramework Auto-Sync'], absolutePath);
    }

    let remoteShort = '';
    if (remote) {
      remoteShort = remote.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
    }

    // Account bepalen: expliciet gekozen, anders detecteren op basis van remote
    let account_id_for_repo = accountId ? parseInt(accountId, 10) : null;
    if (!account_id_for_repo && remoteShort) {
      const detected = await detectAccountForRemote(pool, req.session.user.id, remoteShort);
      if (detected) account_id_for_repo = detected.id;
    }
    // Fallback naar default account indien geen keuze en geen detectie
    if (!account_id_for_repo) {
      const def = await getDefaultAccount(pool, req.session.user.id);
      if (def) account_id_for_repo = def.id;
    }

    if (remoteShort) {
      const existingRemote = git('remote get-url origin', absolutePath);
      const remoteUrl = `https://github.com/${remoteShort}.git`;
      if (existingRemote) git('remote remove origin', absolutePath);
      git(['remote', 'add', 'origin', remoteUrl], absolutePath);
    }

    await pool.query(
      'INSERT INTO repos (user_id, account_id, name, path, remote, group_name) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name=VALUES(name), remote=VALUES(remote), group_name=VALUES(group_name), account_id=VALUES(account_id)',
      [req.session.user.id, account_id_for_repo, name, absolutePath, remoteShort, groupName || '']
    );

    req.flash('success', `Repository "${name}" toegevoegd!`);
    res.redirect('/repos');
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Add repo error:', err);
    req.flash('error', 'Fout bij toevoegen. Probeer opnieuw.');
    res.redirect('/repos/add');
  }
});

router.post('/remove/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    await pool.query('DELETE FROM sync_logs WHERE repo_id = ?', [req.params.id]);
    req.flash('success', 'Repository verwijderd.');
    res.redirect('/repos');
  } catch (err) {
    req.flash('error', 'Verwijderen mislukt.');
    res.redirect('/repos');
  }
});

// Update account koppeling voor een bestaande repo
router.post('/edit/:id', async (req, res) => {
  const { accountId, groupName } = req.body;
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!repo) {
      req.flash('error', 'Repository niet gevonden.');
      return res.redirect('/repos');
    }

    // Account mag null zijn (legacy fallback) — accepteer lege string
    const accId = accountId && accountId !== '' ? parseInt(accountId, 10) : null;
    // Valideer dat het account van deze user is indien ingevuld
    if (accId) {
      const acc = await getAccount(pool, accId, req.session.user.id);
      if (!acc) {
        req.flash('error', 'Ongeldig GitHub account.');
        return res.redirect('/repos/view/' + req.params.id);
      }
    }

    await pool.query('UPDATE repos SET account_id = ?, group_name = ? WHERE id = ? AND user_id = ?',
      [accId, groupName !== undefined ? groupName : repo.group_name, req.params.id, req.session.user.id]);

    req.flash('success', 'Repository bijgewerkt.');
    res.redirect('/repos/view/' + req.params.id);
  } catch (err) {
    req.flash('error', 'Bijwerken mislukt.');
    res.redirect('/repos/view/' + req.params.id);
  }
});

router.get('/sync-all', (req, res) => res.redirect('/repos'));

router.post('/sync-all', async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ?', [req.session.user.id]);
    const io = req.app.get('io');
    const { commitMessage } = req.body;
    let ok = 0, fail = 0;

    for (const repo of repos) {
      const { token } = await getRepoToken(pool, repo);
      const result = await syncRepo(repo, token, { io, log: logSync, commitMessage });
      if (result.ok) { ok++; } else { fail++;
        sendNotification(pool, repo.name, result.reason || 'unknown', `Sync mislukt: ${result.reason || 'onbekend'}`);
      }
    }

    req.flash('success', `Sync klaar: ${ok} geslaagd, ${fail} mislukt.`);
    res.redirect('/repos');
  } catch (err) {
    req.flash('error', 'Sync mislukt.');
    res.redirect('/repos');
  }
});

router.post('/sync/:id', async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!repo) return res.status(404).json({ error: 'Repo niet gevonden' });

    const { token } = await getRepoToken(pool, repo);
    const io = req.app.get('io');
    const { commitMessage } = req.body;
    const result = await syncRepo(repo, token, { io, log: logSync, commitMessage });
    if (!result.ok) {
      const reason = result.reason || 'unknown';
      sendNotification(pool, repo.name, reason, `Sync mislukt: ${reason}`);
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Sync mislukt.' });
  }
});

router.get('/status/:id', async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!repo) return res.status(404).json({ error: 'Repo niet gevonden' });

    const { token } = await getRepoToken(pool, repo);
    const status = getRepoStatus(repo.path, token);
    const data = getRepoData(repo.path);

    if (status.remote && status.remote.includes('@')) {
      status.remote = status.remote.replace(/https:\/\/[^@]+@github\.com\//, '');
      status.remote = status.remote.replace(/\.git$/, '');
    }

    res.json({ ...repo, ...status, gitData: data });
  } catch (err) {
    res.status(500).json({ error: 'Status niet beschikbaar.' });
  }
});

router.get('/view/:id', async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!repo) {
      req.flash('error', 'Repository niet gevonden.');
      return res.redirect('/repos');
    }

    const { token } = await getRepoToken(pool, repo);
    const status = getRepoStatus(repo.path, token);
    const data = getRepoData(repo.path);

    const logs = await pool.query(
      'SELECT * FROM sync_logs WHERE repo_id = ? ORDER BY created_at DESC LIMIT 50',
      [req.params.id]
    );

    const accounts = await listAccountsMeta(pool, req.session.user.id);
    const currentAccount = repo.account_id ? accounts.find((a) => a.id === repo.account_id) : null;

    res.render('repo-view', {
      repo: { ...repo, ...status },
      logs,
      logEntries: data.logEntries,
      changedFiles: data.changedFiles,
      gitStatus: data.gitStatus,
      accounts,
      currentAccount,
    });
  } catch (err) {
    req.flash('error', 'Kon repository niet openen.');
    res.redirect('/repos');
  }
});

// --- Diff viewer & commit detail ----------------------------------------

router.get('/diff/:id', async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!repo) return res.status(404).json({ error: 'Repo niet gevonden' });

    const file = req.query.file;
    if (!file) return res.status(400).json({ error: 'Geen bestand opgegeven' });

    const { token } = await getRepoToken(pool, repo);
    const diff = git(['diff', 'HEAD', '--', file], repo.path, 15000, { token })
      || git(['diff', '--staged', '--', file], repo.path, 15000, { token })
      || '';
    res.json({ file, diff });
  } catch (err) {
    res.status(500).json({ error: 'Diff niet beschikbaar.' });
  }
});

router.get('/commit/:id', async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!repo) return res.status(404).json({ error: 'Repo niet gevonden' });

    const commit = req.query.commit;
    if (!commit) return res.status(400).json({ error: 'Geen commit hash opgegeven' });

    const log = git(`log -1 --format="%H%n%an%n%ae%n%ad%n%s%n%b" ${commit}`, repo.path);
    if (!log) return res.status(404).json({ error: 'Commit niet gevonden' });

    const lines = log.split('\n');
    const stat = git(`diff-tree --no-commit-id --name-status -r ${commit}`, repo.path) || '';
    const shortStat = git(`diff-tree --no-commit-id --shortstat -r ${commit}`, repo.path) || '';

    res.json({
      hash: lines[0] || '',
      author: lines[1] || '',
      email: lines[2] || '',
      date: lines[3] || '',
      subject: lines[4] || '',
      body: lines.slice(5).join('\n').trim(),
      files: stat.split('\n').filter(Boolean),
      shortStat: shortStat.trim(),
    });
  } catch (err) {
    res.status(500).json({ error: 'Commit details niet beschikbaar.' });
  }
});

// --- Notificatie webhook endpoints ----------------------------------------

router.get('/settings/notifications', async (req, res) => {
  const accounts = await listAccountsMeta(pool, req.session.user.id);
  const [user] = await pool.query('SELECT github_user, language FROM users WHERE id = ?', [req.session.user.id]);
  const currentLang = isSupportedLang(user && user.language) ? user.language : DEFAULT_LANG;
  const { getGlobalSetting } = require('../lib/settings');
  const slackUrl = await getGlobalSetting(pool, 'NOTIFY_SLACK_URL') || '';
  const discordUrl = await getGlobalSetting(pool, 'NOTIFY_DISCORD_URL') || '';
  res.render('notifications', {
    accounts, githubUser: user ? user.github_user : '', langList, currentLang,
    slackUrl, discordUrl,
  });
});

router.post('/settings/notifications', async (req, res) => {
  const { slackUrl, discordUrl } = req.body;
  const { setGlobalSetting } = require('../lib/settings');
  try {
    await setGlobalSetting(pool, 'NOTIFY_SLACK_URL', slackUrl || '');
    await setGlobalSetting(pool, 'NOTIFY_DISCORD_URL', discordUrl || '');
    req.flash('success', 'Notificatie-instellingen opgeslagen.');
  } catch (err) {
    req.flash('error', 'Opslaan mislukt.');
  }
  res.redirect('/repos/settings/notifications');
});

router.get('/watch', async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.session.user.id]);
    const enriched = [];
    for (const r of repos) {
      const { token } = await getRepoToken(pool, r);
      const st = getRepoStatus(r.path, token);
      enriched.push({ ...r, ...st });
    }
    res.render('watch', { repos: enriched });
  } catch (err) {
    req.flash('error', 'Kon de watch-pagina niet laden.');
    res.redirect('/repos');
  }
});

// --- Instellingen: accounts CRUD -----------------------------------------

router.get('/settings', async (req, res) => {
  const accounts = await listAccountsMeta(pool, req.session.user.id);
  const [user] = await pool.query('SELECT github_user, language FROM users WHERE id = ?', [req.session.user.id]);
  const currentLang = isSupportedLang(user && user.language) ? user.language : DEFAULT_LANG;
  res.render('settings', {
    accounts,
    githubUser: user ? user.github_user : '',
    token: '', // backward compat met EJS template indien nodig
    langList,
    currentLang,
  });
});

router.post('/accounts/add', async (req, res) => {
  const { label, githubUser, token, isDefault } = req.body;
  if (!label || !githubUser || !token) {
    req.flash('error', 'Label, GitHub gebruikersnaam en token zijn verplicht.');
    return res.redirect('/repos/settings');
  }
  try {
    await addAccount(pool, req.session.user.id, label, githubUser, token, isDefault === 'on');
    req.flash('success', `Account "${label}" toegevoegd.`);
  } catch (err) {
    req.flash('error', 'Account toevoegen mislukt: ' + (err.message || 'onbekend'));
  }
  res.redirect('/repos/settings');
});

router.post('/accounts/:id/edit', async (req, res) => {
  const { label, githubUser, token, isDefault } = req.body;
  try {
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

router.post('/accounts/:id/delete', async (req, res) => {
  try {
    const ok = await deleteAccount(pool, parseInt(req.params.id, 10), req.session.user.id);
    req.flash(ok ? 'success' : 'error', ok ? 'Account verwijderd.' : 'Account niet gevonden.');
  } catch (err) {
    req.flash('error', 'Account verwijderen mislukt.');
  }
  res.redirect('/repos/settings');
});

router.post('/accounts/:id/default', async (req, res) => {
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
    // Update sessie direct zodat de volgende request de nieuwe taal gebruikt
    if (req.session.user) req.session.user.language = lang;
    req.flash('success', req.app.locals.t ? req.app.locals.t('language.saved') : 'Taalvoorkeur opgeslagen.');
    res.redirect('/repos/settings');
  } catch (err) {
    req.flash('error', 'Opslaan mislukt.');
    res.redirect('/repos/settings');
  }
});

// Legacy single-token endpoint (backwards compatible, schrijft naar users tabel)
router.post('/settings', async (req, res) => {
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

  try { base = path.resolve(base); } catch { base = BROWSE_ROOTS[0] || '/'; }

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
          dirs.push({ name: entry.name, type: 'dir', path: full, hasGit: fs.existsSync(path.join(full, '.git')) });
        } else {
          files.push({ name: entry.name, type: 'file', path: full });
        }
      } catch {}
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

module.exports = router;