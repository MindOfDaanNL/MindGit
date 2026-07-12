'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');
const https = require('https');
const pool = require('../db');
const { encrypt, decrypt } = require('../lib/crypto');
const { BROWSE_ROOTS, isWithinRoots } = require('../lib/paths');
const {
  isGitRepo,
  getBranch,
  hasUncommittedChanges,
  getRepoStatus,
  getRepoData,
  syncRepo,
  git,
} = require('../lib/git');
const { getUserGitHub, setUserGitHub, listAccountsMeta, addAccount, updateAccount, deleteAccount, setDefaultAccount, getDefaultAccount, getAccount, getRepoToken, detectAccountForRemote } = require('../lib/settings');
const { langList, isSupportedLang, DEFAULT_LANG } = require('../lib/i18n');

const router = express.Router();
const GITHUB_API = 'https://api.github.com';

// Token-gebaseerde auth voor desktop/mobiel (geen CORS/SameSite issues)
const tokens = new Map(); // token → userId

function generateToken() {
  const crypto = require('crypto');
  return crypto.randomBytes(32).toString('hex');
}

function getTokenUser(req) {
  if (req.session?.user) return req.session.user;
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (match && tokens.has(match[1])) {
    return tokens.get(match[1]);
  }
  return null;
}

function apiOk(data) {
  return { success: true, data };
}

function apiErr(message, code) {
  return { success: false, error: message, code: code || 'ERROR' };
}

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

const isApiAuth = (req, res, next) => {
  const user = getTokenUser(req);
  if (!user) {
    return res.status(401).json(apiErr('Niet ingelogd.', 'UNAUTHORIZED'));
  }
  req.sessionUser = user;
  next();
};

function defaultServerRepoRoot() {
  return BROWSE_ROOTS[0] || path.resolve('.');
}

function serverRepoPath(username, repoName) {
  return path.resolve(path.join(defaultServerRepoRoot(), 'MindGitRepos', username, repoName));
}

// --- Auth ---------------------------------------------------------------

router.post('/auth/login', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json(apiErr('Gebruikersnaam en wachtwoord zijn verplicht.', 'MISSING_CREDENTIALS'));
  }

  try {
    const rows = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
    const user = rows && rows.length ? rows[0] : null;

    const dummyHash = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8.5z6J1l4n9QjQ4nQ4nQ4nQ4nQ4nQ';
    const valid = user ? await bcrypt.compare(password, user.password) : await bcrypt.compare(password, dummyHash);

    if (!user || !valid) {
      return res.status(401).json(apiErr('Ongeldige inloggegevens.', 'INVALID_CREDENTIALS'));
    }

    req.session.user = { id: user.id, username: user.username };
    req.sessionUser = req.session.user;
    const token = generateToken();
    tokens.set(token, { id: user.id, username: user.username });
    return res.json(apiOk({ id: user.id, username: user.username, token }));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('API login error:', err);
    return res.status(500).json(apiErr('Inloggen mislukt.', 'SERVER_ERROR'));
  }
});

router.post('/auth/logout', isApiAuth, (req, res) => {
  // Token verwijderen
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (match) tokens.delete(match[1]);

  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json(apiOk(null));
  });
});

router.get('/auth/me', isApiAuth, (req, res) => {
  res.json(apiOk({ id: req.sessionUser.id, username: req.sessionUser.username }));
});

// --- Repos --------------------------------------------------------------

router.get('/repos', isApiAuth, async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.sessionUser.id]);
    const data = [];
    for (const r of repos) {
      const { token } = await getRepoToken(pool, r);
      const status = getRepoStatus(r.path, token);
      data.push({
        ...r,
        ...status,
        changes: status.changes,
        behind_count: status.behindCount,
        ahead_count: status.aheadCount,
        branch: status.branch,
        gitData: getRepoData(r.path),
      });
    }
    res.json(apiOk(data));
  } catch (err) {
    res.status(500).json(apiErr('Kan repositories niet ophalen.', 'SERVER_ERROR'));
  }
});

router.get('/repos/:id', isApiAuth, async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.sessionUser.id]);
    if (!repo) return res.status(404).json(apiErr('Repository niet gevonden.', 'NOT_FOUND'));

    const { token } = await getRepoToken(pool, repo);
    const status = getRepoStatus(repo.path, token);
    const data = getRepoData(repo.path);
    const logs = await pool.query(
      'SELECT * FROM sync_logs WHERE repo_id = ? ORDER BY created_at DESC LIMIT 50',
      [req.params.id]
    );

    res.json(apiOk({
      ...repo,
      ...status,
      changes: status.changes,
      behind_count: status.behindCount,
      ahead_count: status.aheadCount,
      branch: status.branch,
      gitData: data,
      logs,
    }));
  } catch (err) {
    res.status(500).json(apiErr('Kan repository niet ophalen.', 'SERVER_ERROR'));
  }
});

router.get('/repos/:id/status', isApiAuth, async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.sessionUser.id]);
    if (!repo) return res.status(404).json(apiErr('Repository niet gevonden.', 'NOT_FOUND'));

    const { token } = await getRepoToken(pool, repo);
    const status = getRepoStatus(repo.path, token);

    res.json(apiOk({
      is_git_repo: true,
      branch: status.branch || '',
      changes: status.changes || 0,
      has_uncommitted: (status.changes || 0) > 0,
      ahead: status.aheadCount || 0,
      behind: status.behindCount || 0,
      status_text: status.statusText || '',
    }));
  } catch (err) {
    res.status(500).json(apiErr('Kan status niet ophalen.', 'SERVER_ERROR'));
  }
});

router.post('/repos', isApiAuth, async (req, res) => {
  const { name, path: localPath, remote, groupName, accountId } = req.body;

  if (!name || !localPath) {
    return res.status(400).json(apiErr('Naam en pad zijn verplicht.', 'MISSING_FIELDS'));
  }

  try {
    const absolutePath = path.resolve(localPath);

    if (!fs.existsSync(absolutePath)) {
      return res.status(400).json(apiErr('Lokaal pad bestaat niet op de server.', 'PATH_NOT_FOUND'));
    }

    if (!isWithinRoots(absolutePath, BROWSE_ROOTS)) {
      return res.status(403).json(apiErr('Pad valt buiten de toegestane mappen.', 'PATH_NOT_ALLOWED'));
    }

    if (!isGitRepo(absolutePath)) {
      git('init', absolutePath);
      git(['config', 'user.email', 'mindframework@auto.sync'], absolutePath);
      git(['config', 'user.name', 'MindFramework Auto-Sync'], absolutePath);
    }

    let remoteShort = '';
    if (remote) {
      remoteShort = remote.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
      const existingRemote = git('remote get-url origin', absolutePath);
      const remoteUrl = `https://github.com/${remoteShort}.git`;
      if (existingRemote) git('remote remove origin', absolutePath);
      git(['remote', 'add', 'origin', remoteUrl], absolutePath);
    }

    // Account bepalen
    let account_id_for_repo = accountId ? parseInt(accountId, 10) : null;
    if (!account_id_for_repo && remoteShort) {
      const detected = await detectAccountForRemote(pool, req.sessionUser.id, remoteShort);
      if (detected) account_id_for_repo = detected.id;
    }
    if (!account_id_for_repo) {
      const def = await getDefaultAccount(pool, req.sessionUser.id);
      if (def) account_id_for_repo = def.id;
    }

    await pool.query(
      'INSERT INTO repos (user_id, account_id, name, path, remote, group_name) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name=VALUES(name), remote=VALUES(remote), group_name=VALUES(group_name), account_id=VALUES(account_id)',
      [req.sessionUser.id, account_id_for_repo, name, absolutePath, remoteShort, groupName || '']
    );

    res.json(apiOk({ name, path: absolutePath, remote: remoteShort, group_name: groupName || '', account_id: account_id_for_repo }));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('API add repo error:', err);
    res.status(500).json(apiErr('Kan repository niet toevoegen.', 'SERVER_ERROR'));
  }
});

router.post('/repos/create', isApiAuth, async (req, res) => {
  const { repoName, description, isPrivate, groupName, accountId } = req.body;

  if (!repoName) {
    return res.status(400).json(apiErr('Repository naam is verplicht.', 'MISSING_FIELDS'));
  }

  try {
    let token, githubUser, account_id_for_repo = null;

    if (accountId) {
      const acc = await getAccount(pool, parseInt(accountId, 10), req.sessionUser.id);
      if (!acc || !acc.token) {
        return res.status(400).json(apiErr('Geselecteerd GitHub account is ongeldig.', 'INVALID_ACCOUNT'));
      }
      token = acc.token;
      githubUser = acc.githubUser;
      account_id_for_repo = acc.id;
    } else {
      const def = await getDefaultAccount(pool, req.sessionUser.id);
      if (def) {
        token = def.token;
        githubUser = def.githubUser;
        account_id_for_repo = def.id;
      } else {
        const legacy = await getUserGitHub(pool, req.sessionUser.id);
        token = legacy.token;
        githubUser = legacy.githubUser;
      }
    }

    if (!token || !githubUser) {
      return res.status(400).json(apiErr('Stel eerst een GitHub account in.', 'MISSING_SETTINGS'));
    }

    const created = await apiRequest('POST', '/user/repos', token, {
      name: repoName,
      description: description || `Repo: ${repoName}`,
      private: !!isPrivate,
    });

    const remoteShort = `${githubUser}/${repoName}`;
    const absolutePath = serverRepoPath(req.sessionUser.username, repoName);

    if (!isWithinRoots(absolutePath, BROWSE_ROOTS)) {
      return res.status(403).json(apiErr('Doelpad valt buiten de toegestane mappen.', 'PATH_NOT_ALLOWED'));
    }

    if (!fs.existsSync(absolutePath)) {
      fs.mkdirSync(absolutePath, { recursive: true });
    }

    const remoteUrl = `https://github.com/${remoteShort}.git`;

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
      [req.sessionUser.id, account_id_for_repo, repoName, absolutePath, remoteShort, groupName || '']
    );

    const [repo] = await pool.query('SELECT * FROM repos WHERE user_id = ? AND remote = ?', [req.sessionUser.id, remoteShort]);

    res.json(apiOk({ id: repo.id, name: repoName, path: absolutePath, remote: remoteShort, group_name: groupName || '', account_id: account_id_for_repo, html_url: created.html_url }));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('API create repo error:', err);
    res.status(500).json(apiErr('Kan repository niet aanmaken op GitHub.', 'SERVER_ERROR'));
  }
});

router.post('/repos/:id/sync', isApiAuth, async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.sessionUser.id]);
    if (!repo) return res.status(404).json(apiErr('Repository niet gevonden.', 'NOT_FOUND'));

    const { token } = await getRepoToken(pool, repo);
    const io = req.app.get('io');
    const { commitMessage } = req.body;
    const result = await syncRepo(repo, token, { io, log: async (id, action, message) => {
      try {
        await pool.query('INSERT INTO sync_logs (repo_id, action, message) VALUES (?, ?, ?)', [id, action, message]);
      } catch {}
    }, commitMessage });

    res.json(apiOk(result));
  } catch (err) {
    res.status(500).json(apiErr('Sync mislukt.', 'SERVER_ERROR'));
  }
});

// --- Branches -----------------------------------------------------------

router.get('/repos/:id/branches', isApiAuth, async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.sessionUser.id]);
    if (!repo) return res.status(404).json(apiErr('Repository niet gevonden.', 'NOT_FOUND'));

    const list = git('branch -a', repo.path);
    const branches = (list || '').split('\n').map((b) => b.replace(/^\*?\s*/, '').trim()).filter(Boolean);
    res.json(apiOk({ current: getBranch(repo.path), branches }));
  } catch (err) {
    res.status(500).json(apiErr('Kan branches niet ophalen.', 'SERVER_ERROR'));
  }
});

router.post('/repos/:id/branches/switch', isApiAuth, async (req, res) => {
  const { branch } = req.body;
  if (!branch) return res.status(400).json(apiErr('Branch naam is verplicht.', 'MISSING_FIELDS'));

  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.sessionUser.id]);
    if (!repo) return res.status(404).json(apiErr('Repository niet gevonden.', 'NOT_FOUND'));

    const output = git(['checkout', branch], repo.path);
    if (output === null) {
      return res.status(400).json(apiErr(`Kan niet switchen naar ${branch}. Controleer of er geen ongecommitte wijzigingen zijn.`, 'SWITCH_FAILED'));
    }
    res.json(apiOk({ current: getBranch(repo.path), output }));
  } catch (err) {
    res.status(500).json(apiErr('Branch switch mislukt.', 'SERVER_ERROR'));
  }
});

// --- Conflict resolution ------------------------------------------------

router.post('/repos/:id/resolve-conflict', isApiAuth, async (req, res) => {
  const { strategy } = req.body;
  if (!['ours', 'theirs', 'abort'].includes(strategy)) {
    return res.status(400).json(apiErr('Strategie moet ours, theirs of abort zijn.', 'INVALID_STRATEGY'));
  }

  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.sessionUser.id]);
    if (!repo) return res.status(404).json(apiErr('Repository niet gevonden.', 'NOT_FOUND'));

    const { token } = await getRepoToken(pool, repo);
    const branch = getBranch(repo.path);

    git('fetch origin', repo.path, 15000, { token });

    if (strategy === 'abort') {
      git('merge --abort', repo.path);
      return res.json(apiOk({ aborted: true, current: getBranch(repo.path) }));
    }

    if (hasUncommittedChanges(repo.path)) {
      git('add -A', repo.path);
      git(['commit', '-m', 'auto-sync: resolve'], repo.path);
    }

    let mergeResult = git(['merge', '-s', 'recursive', '-X', strategy, '--no-edit', `origin/${branch}`], repo.path, 30000, { token });

    // Als git de merge niet automatisch kon oplossen (bijv. delete/modify-conflict),
    // los het handmatig op door per onopgelost bestand de gekozen kant te kiezen.
    if (mergeResult === null) {
      const unmerged = git('diff --name-only --diff-filter=U', repo.path);
      if (!unmerged) {
        git('merge --abort', repo.path);
        return res.status(400).json(apiErr('Kon conflict niet automatisch oplossen. Los handmatig op.', 'MERGE_FAILED'));
      }

      for (const file of unmerged.split('\n').map((f) => f.trim()).filter(Boolean)) {
        const statusLine = git(`status --porcelain -- ${file}`, repo.path) || '';
        const xy = statusLine.replace(/^\s*/, '').substring(0, 2);
        // status letters: X=our stage, Y=their stage; D = deleted, U = updated, A = added
        let resolved = false;
        if (strategy === 'ours') {
          if (xy[0] === 'D') {
            // Wij hebben het bestand verwijderd; accepteer onze verwijdering
            resolved = git(['rm', file], repo.path) !== null;
          } else {
            resolved = git(['checkout', '--ours', '--', file], repo.path) !== null;
          }
        } else {
          if (xy[1] === 'D') {
            // Zij hebben het bestand verwijderd; accepteer hun verwijdering
            resolved = git(['rm', file], repo.path) !== null;
          } else {
            resolved = git(['checkout', '--theirs', '--', file], repo.path) !== null;
          }
        }
        if (!resolved) {
          git('merge --abort', repo.path);
          return res.status(400).json(apiErr(`Kon bestand niet oplossen: ${file}`, 'MERGE_FAILED'));
        }
      }

      git('add -A', repo.path);
      const commit = git(['commit', '-m', `auto-sync: resolve (${strategy})`], repo.path);
      if (commit === null) {
        git('merge --abort', repo.path);
        return res.status(400).json(apiErr('Kon conflict niet automatisch oplossen. Los handmatig op.', 'MERGE_FAILED'));
      }
    }

    const pushResult = git(['push', 'origin', branch], repo.path, 30000, { token });
    if (pushResult === null) {
      return res.status(400).json(apiErr('Push mislukt na conflict oplossing.', 'PUSH_FAILED'));
    }

    res.json(apiOk({ current: getBranch(repo.path), branch, strategy }));
  } catch (err) {
    res.status(500).json(apiErr('Conflict oplossing mislukt.', 'SERVER_ERROR'));
  }
});

// --- Settings -----------------------------------------------------------

router.get('/settings', isApiAuth, async (req, res) => {
  try {
    const [user] = await pool.query('SELECT github_user, language FROM users WHERE id = ?', [req.sessionUser.id]);
    const accounts = await listAccountsMeta(pool, req.sessionUser.id);
    res.json(apiOk({
      githubUser: user ? user.github_user : '',
      accounts,
      language: isSupportedLang(user && user.language) ? user.language : DEFAULT_LANG,
      languages: langList,
    }));
  } catch (err) {
    res.status(500).json(apiErr('Kan instellingen niet ophalen.', 'SERVER_ERROR'));
  }
});

router.get('/settings/token', isApiAuth, async (req, res) => {
  try {
    const { token } = await getUserGitHub(pool, req.sessionUser.id);
    res.json(apiOk({ token }));
  } catch (err) {
    res.status(500).json(apiErr('Kan token niet ophalen.', 'SERVER_ERROR'));
  }
});

router.post('/settings', isApiAuth, async (req, res) => {
  const { token, githubUser } = req.body;
  try {
    await setUserGitHub(pool, req.sessionUser.id, token, githubUser);
    res.json(apiOk(null));
  } catch (err) {
    res.status(500).json(apiErr('Opslaan mislukt.', 'SERVER_ERROR'));
  }
});

router.post('/settings/language', isApiAuth, async (req, res) => {
  const { language } = req.body;
  const lang = isSupportedLang(language) ? language : DEFAULT_LANG;
  try {
    await pool.query('UPDATE users SET language = ? WHERE id = ?', [lang, req.sessionUser.id]);
    if (req.session.user) req.session.user.language = lang;
    res.json(apiOk({ language: lang }));
  } catch (err) {
    res.status(500).json(apiErr('Opslaan mislukt.', 'SERVER_ERROR'));
  }
});

// --- Accounts (multi-account) ---------------------------------------------

router.get('/accounts', isApiAuth, async (req, res) => {
  try {
    const accounts = await listAccountsMeta(pool, req.sessionUser.id);
    res.json(apiOk(accounts));
  } catch (err) {
    res.status(500).json(apiErr('Kan accounts niet ophalen.', 'SERVER_ERROR'));
  }
});

router.post('/accounts', isApiAuth, async (req, res) => {
  const { label, githubUser, token, isDefault } = req.body;
  if (!label || !githubUser || !token) {
    return res.status(400).json(apiErr('Label, githubUser en token zijn verplicht.', 'MISSING_FIELDS'));
  }
  try {
    const acc = await addAccount(pool, req.sessionUser.id, label, githubUser, token, !!isDefault);
    res.json(apiOk({ id: acc.id, label: acc.label, githubUser: acc.githubUser, isDefault: acc.isDefault }));
  } catch (err) {
    res.status(500).json(apiErr('Account toevoegen mislukt: ' + (err.message || ''), 'SERVER_ERROR'));
  }
});

router.put('/accounts/:id', isApiAuth, async (req, res) => {
  const { label, githubUser, token, isDefault } = req.body;
  try {
    const fields = {
      label: label !== undefined ? label : undefined,
      githubUser: githubUser !== undefined ? githubUser : undefined,
      token: token && token.length > 0 ? token : undefined,
      isDefault: !!isDefault,
    };
    const acc = await updateAccount(pool, parseInt(req.params.id, 10), req.sessionUser.id, fields);
    if (!acc) return res.status(404).json(apiErr('Account niet gevonden.', 'NOT_FOUND'));
    res.json(apiOk({ id: acc.id, label: acc.label, githubUser: acc.githubUser, isDefault: acc.isDefault }));
  } catch (err) {
    res.status(500).json(apiErr('Account bijwerken mislukt.', 'SERVER_ERROR'));
  }
});

router.delete('/accounts/:id', isApiAuth, async (req, res) => {
  try {
    const ok = await deleteAccount(pool, parseInt(req.params.id, 10), req.sessionUser.id);
    if (!ok) return res.status(404).json(apiErr('Account niet gevonden.', 'NOT_FOUND'));
    res.json(apiOk(null));
  } catch (err) {
    res.status(500).json(apiErr('Account verwijderen mislukt.', 'SERVER_ERROR'));
  }
});

router.post('/accounts/:id/default', isApiAuth, async (req, res) => {
  try {
    const ok = await setDefaultAccount(pool, parseInt(req.params.id, 10), req.sessionUser.id);
    if (!ok) return res.status(404).json(apiErr('Account niet gevonden.', 'NOT_FOUND'));
    res.json(apiOk(null));
  } catch (err) {
    res.status(500).json(apiErr('Default wijzigen mislukt.', 'SERVER_ERROR'));
  }
});

module.exports = router;
