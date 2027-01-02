'use strict';

require('dotenv').config();

const express = require('express');
const fs = require('fs');
const path = require('path');
const pool = require('../../db');
const { BROWSE_ROOTS, isWithinRoots } = require('../../lib/paths');
const {
  git,
  gitAsync,
  isGitRepo,
  getBranchAsync,
  getRepoStatusAsync,
  getRepoDataAsync,
  syncRepo,
} = require('../../lib/git');
const {
  getUserGitHub,
  listAccountsMeta,
  getAccount,
  getDefaultAccount,
  getRepoToken,
  detectAccountForRemote,
} = require('../../lib/settings');
const { registerLocalProject, scheduleNodeRegistration } = require('../../lib/projecten-registration');
const {
  DEFAULT_LANG,
} = require('../../lib/i18n');
const { sendNotification } = require('../../lib/notify');
const { apiRequest, getRateStatus } = require('../../lib/github-api');
const { logSync } = require('../../lib/db-helpers');
const { GIT_TIMEOUT, GIT_LONG_TIMEOUT, GIT_FETCH_INTERVAL } = require('../../lib/constants');
const {
  isRepoLocal,
  getOnlineNodeForRepo,
  getOfflineAgentRepoIds,
  nodeRepoStatus,
  nodeRepoData,
  nodeRepoCommit,
  nodeRepoDiff,
} = require('../../lib/node-repo');
const {
  getTagsForRepos,
  setRepoTags,
  listTags,
  getSavedFilters,
} = require('../../lib/repo-meta');
const {
  listNodes,
  assignRepoToNode,
} = require('../../lib/node');
const {
  scheduleSyncForNodeRepo,
  scheduleCreateForNodeRepo,
  isConflictResult,
} = require('../../lib/sync-orchestrator');


const router = express.Router();

const syncLimiter = require('express-rate-limit')({
  windowMs: 1 * 60 * 1000,
  max: 30,
  message: 'Te veel sync requests, probeer later opnieuw.',
});

// Status voor een repo: node-only repo's (pad bestaat niet op de server) halen
// hun status bij een online node, de rest lokaal zoals voorheen.
async function repoStatusWithNode(pool, repo, opts) {
  if (!isRepoLocal(repo)) {
    const st = await nodeRepoStatus(pool, repo.id);
    if (st) return st;
  }
  const { token } = await getRepoToken(pool, repo);
  return getRepoStatusAsync(repo.path, token, opts);
}

// --- Routes ---------------------------------------------------------------


router.get('/', async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.session.user.id]);
    const accounts = await listAccountsMeta(pool, req.session.user.id);
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    const offlineAgentRepoIds = await getOfflineAgentRepoIds(pool, req.session.user.id);

    const tagsByRepo = await getTagsForRepos(pool, repos.map((r) => r.id));
    const enriched = await Promise.all(repos.map(async (r) => {
      const st = await repoStatusWithNode(pool, r, { skipFetch: true });
      const account = r.account_id ? accountById.get(r.account_id) : null;
      return { ...r, ...st, account, tags: tagsByRepo.get(r.id) || [], agentOffline: offlineAgentRepoIds.has(r.id) };
    }));
    const tagList = await listTags(pool, req.session.user.id);
    const savedFilters = await getSavedFilters(pool, req.session.user.id);
    res.render('dashboard', { repos: enriched, token: '', accounts, tagList, savedFilters });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.render('dashboard', { repos: [], token: '', accounts: [], tagList: [], savedFilters: [] });
  }
});

// JSON-endpoint voor de rate-limit-widget op het dashboard. Looseert de
// widgets async op (blokkeert de dashboard-load niet). ?force=1 negeert de
// 60s-cache voor een "op dit moment"-check via de Vernieuw-knop.
router.get('/dashboard/rate-limits', async (req, res) => {
  try {
    const accounts = await listAccountsMeta(pool, req.session.user.id);
    const force = req.query.force === '1' || req.query.force === 'true';
    const out = new Array(accounts.length);
    await Promise.allSettled(accounts.map(async (a, i) => {
      try {
        const full = await getAccount(pool, a.id, req.session.user.id);
        if (!full || !full.token) return;
        const status = await getRateStatus(full.token, { force });
        out[i] = {
          id: a.id,
          label: a.label,
          githubUser: a.github_user,
          primary: status.primary,
          secondary: status.secondary,
          state: status.state,
        };
      } catch { /* account over: widget laat het weg */ }
    }));
    res.json({ ok: true, accounts: out.filter(Boolean) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Rate-limit kon niet worden opgehaald.' });
  }
});

router.get('/create', async (req, res) => {
  const accounts = await listAccountsMeta(pool, req.session.user.id);
  const allNodes = await listNodes(pool, req.session.user.id);
  const nodes = (allNodes || []).filter((n) => n.status === 'online');
  res.render('create-repo', { accounts, browseRoot: BROWSE_ROOTS[0] || '/home', nodes });
});

router.post('/create', async (req, res) => {
  const { repoName, description, isPrivate, groupName, accountId } = req.body;
  let { localPath } = req.body;
  const agentId = req.body.agentId ? parseInt(req.body.agentId, 10) : null;

  let targetNode = null;
  if (agentId) {
    try {
      const [n] = await pool.query('SELECT * FROM nodes WHERE id = ? AND user_id = ?', [agentId, req.session.user.id]);
      if (!n) {
        req.flash('error', 'Geselecteerde agent bestaat niet.');
        return res.redirect('/repos/create');
      }
      if (n.status !== 'online') {
        req.flash('error', `Agent "${n.name}" is offline.`);
        return res.redirect('/repos/create');
      }
      targetNode = n;
    } catch (err) {
      req.flash('error', 'Agent selectie mislukt.');
      return res.redirect('/repos/create');
    }
  }

  if (!repoName) {
    req.flash('error', 'Repository naam is verplicht.');
    return res.redirect('/repos/create');
  }

  // Als geen lokaal pad is ingevuld, gebruik de ingestelde standaardmap.
  // Voor een agent komt deze uit default_path; voor de hoofdserver uit de eerste BROWSE_ROOTS-map.
  localPath = String(localPath || '').trim();
  if (!localPath) {
    localPath = targetNode?.default_path || BROWSE_ROOTS[0] || '';
  }

  if (!localPath) {
    req.flash('error', 'Geen standaardmap ingesteld. Vul een lokaal pad in of stel een browse-map in.');
    return res.redirect('/repos/create');
  }

  // Pad-controle geldt alleen voor de server-modus; bij een gekozen agent is
  // het pad op de doel-machine en moet dit niet op de server gecontroleerd worden.
  if (!targetNode && !isWithinRoots(path.resolve(localPath), BROWSE_ROOTS)) {
    req.flash('error', `Het opgegeven pad valt buiten de toegestane mappen op de server (${BROWSE_ROOTS.join(', ')}). Kies een agent als doel óf gebruik een pad binnen deze mappen.`);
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

    // Aanmaken op een agent (doel-machine) i.p.v. lokaal op de server
    if (targetNode) {
      // Pad NIET op de server resolven: het is een pad op de doel-machine.
      // path.resolve() op een Windows-pad (D:\...) zou hier onzin geven.
      let baseDir = String(localPath || '').replace(/[\\/]+$/, '');
      if (baseDir.match(/^[A-Za-z]:/) && !baseDir.includes('\\')) {
        baseDir = baseDir.replace(/^([A-Za-z]):/, '$1:\\');
      }
      const sep = targetNode.platform === 'windows' ? '\\' : '/';
      const agentPath = baseDir + sep + repoName;
      const repoRes = await pool.query(
        'INSERT INTO repos (user_id, account_id, name, path, remote, group_name) VALUES (?, ?, ?, ?, ?, ?)',
        [req.session.user.id, account_id_for_repo, repoName, agentPath, `${githubUser}/${repoName}`, groupName || '']
      );
      await assignRepoToNode(pool, targetNode.id, repoRes.insertId, 'bidirectional', false, agentPath);
      await scheduleCreateForNodeRepo(targetNode.id, repoRes.insertId);
      req.flash('success', `Repository "${repoName}" wordt aangemaakt op agent "${targetNode.name}".`);
      return res.redirect('/repos');
    }

    const absolutePath = path.resolve(path.join(localPath, repoName));
    if (!isWithinRoots(absolutePath, BROWSE_ROOTS)) {
      req.flash('error', `Doelpad buiten de toegestane mappen op de server (${BROWSE_ROOTS.join(', ')}). Kies hierboven een agent als doel óf gebruik een pad binnen deze mappen.`);
      return res.redirect('/repos/create');
    }

    if (!fs.existsSync(absolutePath)) {
      fs.mkdirSync(absolutePath, { recursive: true });
    }

    const remoteUrl = `https://github.com/${githubUser}/${repoName}.git`;

    if (!isGitRepo(absolutePath)) {
      await gitAsync('init', absolutePath);
      await gitAsync(['config', 'user.email', 'mindframework@auto.sync'], absolutePath);
      await gitAsync(['config', 'user.name', 'MindFramework Auto-Sync'], absolutePath);
      await gitAsync(['remote', 'add', 'origin', remoteUrl], absolutePath);

      const files = fs.readdirSync(absolutePath).filter((f) => !f.startsWith('.'));
      if (files.length === 0) {
        fs.writeFileSync(path.join(absolutePath, 'README.md'), `# ${repoName}\n\n${description || ''}\n`);
      }
      await gitAsync(['add', '-A'], absolutePath);
      await gitAsync(['commit', '-m', 'Initial commit'], absolutePath);
    } else {
      const existing = await gitAsync('remote get-url origin', absolutePath);
      if (!existing || !existing.includes('github.com')) {
        if (existing) await gitAsync(['remote', 'remove', 'origin'], absolutePath);
        await gitAsync(['remote', 'add', 'origin', remoteUrl], absolutePath);
      }
    }

    const branch = await getBranchAsync(absolutePath);
    await gitAsync(['push', '-u', 'origin', branch], absolutePath, GIT_LONG_TIMEOUT, { token });

    const repoInsert = await pool.query(
      'INSERT INTO repos (user_id, account_id, name, path, remote, group_name) VALUES (?, ?, ?, ?, ?, ?)',
      [req.session.user.id, account_id_for_repo, repoName, absolutePath, `${githubUser}/${repoName}`, groupName || '']
    );

    const registration = await registerLocalProject(pool, { id: repoInsert.insertId, name: repoName, path: absolutePath, group_name: groupName });
    if (registration.status === 'failed') req.flash('error', `Repository aangemaakt; Projecten CLI: ${registration.error}`);

    req.flash('success', `Repository "${repoName}" aangemaakt en gesynct!`);
    res.redirect('/repos');
  } catch (err) {
    console.error('Create repo error:', err);
    req.flash('error', 'Fout bij aanmaken. Controleer je instellingen en probeer opnieuw.');
    res.redirect('/repos/create');
  }
});

router.get('/add', async (req, res) => {
  const accounts = await listAccountsMeta(pool, req.session.user.id);
  const allNodes = await listNodes(pool, req.session.user.id);
  const nodes = (allNodes || []).filter((n) => n.status === 'online');
  res.render('add-repo', { accounts, browseRoot: BROWSE_ROOTS[0] || '/home', nodes });
});

// Lijst met bestaande GitHub repositories voor het importeren/toevoegen.
router.get('/github-repos', async (req, res) => {
  try {
    let token = null;
    const accountId = req.query.accountId ? parseInt(req.query.accountId, 10) : null;
    if (accountId) {
      const acc = await getAccount(pool, accountId, req.session.user.id);
      if (acc) token = acc.token;
    }
    if (!token) {
      const def = await getDefaultAccount(pool, req.session.user.id);
      if (def) token = def.token;
    }
    if (!token) {
      const legacy = await getUserGitHub(pool, req.session.user.id);
      token = legacy.token;
    }
    if (!token) return res.status(400).json({ error: 'Geen GitHub account gekoppeld.' });

    const repos = await apiRequest('GET', '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member', token);
    const list = (Array.isArray(repos) ? repos : []).map((r) => ({
      fullName: r.full_name,
      name: r.name,
      private: !!r.private,
      description: r.description || '',
      cloneUrl: r.clone_url || '',
    }));
    res.json({ repos: list });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Kon GitHub repositories niet laden.' });
  }
});

router.post('/add', async (req, res) => {
  const { name, remote, groupName, accountId } = req.body;
  let { localPath } = req.body;
  const agentId = req.body.agentId ? parseInt(req.body.agentId, 10) : null;

  let targetNode = null;
  if (agentId) {
    try {
      const [n] = await pool.query('SELECT * FROM nodes WHERE id = ? AND user_id = ?', [agentId, req.session.user.id]);
      if (!n) {
        req.flash('error', 'Geselecteerde agent bestaat niet.');
        return res.redirect('/repos/add');
      }
      if (n.status !== 'online') {
        req.flash('error', `Agent "${n.name}" is offline.`);
        return res.redirect('/repos/add');
      }
      targetNode = n;
    } catch (err) {
      req.flash('error', 'Agent selectie mislukt.');
      return res.redirect('/repos/add');
    }
  }

  if (!name) {
    req.flash('error', 'Naam is verplicht.');
    return res.redirect('/repos/add');
  }

  // Leeg veld = standaardmap: default_path van de gekozen agent,
  // of de eerste ingestelde server-browse-map.
  localPath = String(localPath || '').trim();
  if (!localPath) {
    localPath = targetNode?.default_path || BROWSE_ROOTS[0] || '';
  }

  if (!localPath) {
    req.flash('error', 'Geen standaardmap ingesteld. Vul een lokaal pad in of stel een browse-map in.');
    return res.redirect('/repos/add');
  }

  try {
    let absolutePath;

    if (targetNode) {
      // Pad is op de doel-machine, niet op de server. Niet resolven/valideren.
      absolutePath = String(localPath).replace(/[\\/]+$/, '');
      if (absolutePath.match(/^[A-Za-z]:/) && !absolutePath.includes('\\')) {
        absolutePath = absolutePath.replace(/^([A-Za-z]):/, '$1:\\');
      }
    } else {
      absolutePath = path.resolve(localPath);

      if (!isWithinRoots(absolutePath, BROWSE_ROOTS)) {
        req.flash('error', 'Pad valt buiten de toegestane mappen.');
        return res.redirect('/repos/add');
      }

      if (!fs.existsSync(absolutePath)) {
        req.flash('error', 'Pad bestaat niet.');
        return res.redirect('/repos/add');
      }

      if (!isGitRepo(absolutePath)) {
        await gitAsync('init', absolutePath);
        await gitAsync(['config', 'user.email', 'mindframework@auto.sync'], absolutePath);
        await gitAsync(['config', 'user.name', 'MindFramework Auto-Sync'], absolutePath);
      }
    }

    let remoteShort = '';
    if (remote) {
      remoteShort = remote.replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
    }

    let account_id_for_repo = accountId ? parseInt(accountId, 10) : null;
    if (!account_id_for_repo && remoteShort) {
      const detected = await detectAccountForRemote(pool, req.session.user.id, remoteShort);
      if (detected) account_id_for_repo = detected.id;
    }
    if (!account_id_for_repo) {
      const def = await getDefaultAccount(pool, req.session.user.id);
      if (def) account_id_for_repo = def.id;
    }
    if (!account_id_for_repo) account_id_for_repo = null; // voorkom account_id=0 (FK-violatie)

    // Toevoegen op een agent (doel-machine): geen git-operaties op de server.
    // De remote wordt op de agent gezet zodra de sync-taak draait.
    if (targetNode) {
      await pool.query(
        'INSERT INTO repos (user_id, account_id, name, path, remote, group_name) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name=VALUES(name), remote=VALUES(remote), group_name=VALUES(group_name), account_id=VALUES(account_id)',
        [req.session.user.id, account_id_for_repo, name, absolutePath, remoteShort, groupName || '']
      );
      const [row] = await pool.query('SELECT id FROM repos WHERE user_id = ? AND path = ?', [req.session.user.id, absolutePath]);
      const repoId = row ? row.id : null;
      if (repoId) {
        await assignRepoToNode(pool, targetNode.id, repoId, 'bidirectional', false, absolutePath);
        // Alleen syncen als er een remote is; anders zou de agent een ongeldige
        // remote-URL zetten. Zonder remote blijft het een lokale node-repo.
        const taskId = remoteShort ? await scheduleSyncForNodeRepo(targetNode.id, repoId, 'sync') : null;
        await scheduleNodeRegistration(pool, targetNode.id, repoId, taskId);
      }
      req.flash('success', `Repository "${name}" toegevoegd op agent "${targetNode.name}".`);
      return res.redirect('/repos');
    }

    if (remoteShort) {
      const existingRemote = await gitAsync('remote get-url origin', absolutePath);
      const remoteUrl = `https://github.com/${remoteShort}.git`;
      if (existingRemote) await gitAsync(['remote', 'remove', 'origin'], absolutePath);
      await gitAsync(['remote', 'add', 'origin', remoteUrl], absolutePath);
    }

    await pool.query(
      'INSERT INTO repos (user_id, account_id, name, path, remote, group_name) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE name=VALUES(name), remote=VALUES(remote), group_name=VALUES(group_name), account_id=VALUES(account_id)',
      [req.session.user.id, account_id_for_repo, name, absolutePath, remoteShort, groupName || '']
    );

    const [savedRepo] = await pool.query('SELECT id FROM repos WHERE user_id = ? AND path = ?', [req.session.user.id, absolutePath]);
    const registration = await registerLocalProject(pool, { id: savedRepo.id, name, path: absolutePath, group_name: groupName });
    if (registration.status === 'failed') req.flash('error', `Repository toegevoegd; Projecten CLI: ${registration.error}`);

    req.flash('success', `Repository "${name}" toegevoegd!`);
    res.redirect('/repos');
  } catch (err) {
    console.error('Add repo error:', err);
    req.flash('error', 'Fout bij toevoegen. Probeer opnieuw.');
    res.redirect('/repos/add');
  }
});

router.post('/remove/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    // sync_logs verdwijnt automatisch via FOREIGN KEY ... ON DELETE CASCADE.
    req.flash('success', 'Repository verwijderd.');
    res.redirect('/repos');
  } catch (err) {
    req.flash('error', 'Verwijderen mislukt.');
    res.redirect('/repos');
  }
});

// Update account koppeling voor een bestaande repo
router.post('/edit/:id', async (req, res) => {
  const { accountId, groupName, tags } = req.body;
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!repo) {
      req.flash('error', 'Repository niet gevonden.');
      return res.redirect('/repos');
    }

    const accId = accountId && accountId !== '' ? parseInt(accountId, 10) : null;
    if (accId) {
      const acc = await getAccount(pool, accId, req.session.user.id);
      if (!acc) {
        req.flash('error', 'Ongeldig GitHub account.');
        return res.redirect('/repos/view/' + req.params.id);
      }
    }

    await pool.query('UPDATE repos SET account_id = ?, group_name = ? WHERE id = ? AND user_id = ?',
      [accId, groupName !== undefined ? groupName : repo.group_name, req.params.id, req.session.user.id]);

    if (tags !== undefined) {
      await setRepoTags(pool, repo.id, tags);
    }

    req.flash('success', 'Repository bijgewerkt.');
    res.redirect('/repos/view/' + req.params.id);
  } catch (err) {
    req.flash('error', 'Bijwerken mislukt.');
    res.redirect('/repos/view/' + req.params.id);
  }
});

router.get('/sync-all', (req, res) => res.redirect('/repos'));

router.post('/sync-all', syncLimiter, async (req, res) => {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ?', [req.session.user.id]);
    const io = req.app.get('io');
    const { commitMessage } = req.body;
    let ok = 0, fail = 0;

    for (const repo of repos) {
      if (!isRepoLocal(repo)) {
        const nodeId = await getOnlineNodeForRepo(pool, repo.id);
        if (nodeId) {
          await scheduleSyncForNodeRepo(nodeId, repo.id, 'sync', commitMessage, 5);
          ok++;
          continue;
        }
      }
      const { token } = await getRepoToken(pool, repo);
      const result = await syncRepo(repo, token, { io, log: logSync, commitMessage });
      if (io) {
        const st = await getRepoStatusAsync(repo.path, token);
        const rd = await getRepoDataAsync(repo.path);
        io.to(`repo-${repo.id}`).emit('repo-update', {
          id: repo.id, name: repo.name, path: repo.path, remote: repo.remote, status: st, gitData: rd,
        });
      }
      if (result.ok) {
        ok++;
        await sendNotification(pool, repo.name, 'success', `Synchronisatie geslaagd voor ${repo.name}`, repo.user_id, {
          event: 'sync_success', remote: repo.remote,
        });
      } else {
        fail++;
        await sendNotification(pool, repo.name, result.reason || 'unknown', `Sync mislukt: ${result.reason || 'onbekend'}`, repo.user_id, {
          event: 'sync_failed', remote: repo.remote, error: result.reason || 'onbekend',
        });
      }
    }

    req.flash('success', `Sync klaar: ${ok} geslaagd, ${fail} mislukt.`);
    res.redirect('/repos');
  } catch (err) {
    req.flash('error', 'Sync mislukt.');
    res.redirect('/repos');
  }
});

router.post('/sync/:id', syncLimiter, async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!repo) return res.status(404).json({ error: 'Repo niet gevonden' });

    const io = req.app.get('io');
    const { commitMessage } = req.body;

    if (!isRepoLocal(repo)) {
      const nodeId = await getOnlineNodeForRepo(pool, repo.id);
      if (nodeId) {
        const taskId = await scheduleSyncForNodeRepo(nodeId, repo.id, 'sync', commitMessage, 5);
        if (io) io.to(`repo-${repo.id}`).emit('sync-log', { msg: 'Sync naar node gepland', type: 'info' });
        return res.json({ ok: true, queued: true, nodeId, taskId });
      }
      return res.status(409).json({
        ok: false,
        reason: 'node-offline',
        error: 'Geen online agent gevonden voor deze repository.',
      });
    }

    const { token } = await getRepoToken(pool, repo);
    const result = await syncRepo(repo, token, { io, log: logSync, commitMessage });
    refreshCache.delete(`refresh_${req.session.user.id}`);
    if (io) {
      const st = await getRepoStatusAsync(repo.path, token);
      const rd = await getRepoDataAsync(repo.path);
      io.to(`repo-${repo.id}`).emit('repo-update', {
        id: repo.id, name: repo.name, path: repo.path, remote: repo.remote, status: st, gitData: rd,
      });
    }
    if (result.ok) {
      await sendNotification(pool, repo.name, 'success', `Synchronisatie geslaagd voor ${repo.name}`, repo.user_id, {
        event: 'sync_success', remote: repo.remote,
      });
    } else {
      const reason = result.reason || 'unknown';
      await sendNotification(pool, repo.name, reason, `Sync mislukt: ${reason}`, repo.user_id, {
        event: 'sync_failed', remote: repo.remote, error: reason,
      });
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Sync mislukt.' });
  }
});

// Status van een geplande node-sync. De repo-pagina pollt dit na een sync
// zodat "queued" niet als "voltooid" wordt getoond.
router.get('/sync-task/:id', async (req, res) => {
  try {
    const [task] = await pool.query(
      `SELECT q.id, q.repo_id, q.action, q.status, q.result, q.created_at, q.started_at, q.completed_at
       FROM node_sync_queue q
       JOIN repos r ON r.id = q.repo_id
       WHERE q.id = ? AND r.user_id = ?`,
      [req.params.id, req.session.user.id]
    );
    if (!task) return res.status(404).json({ error: 'Sync-taak niet gevonden.' });

    let result = task.result;
    if (typeof result === 'string') {
      try { result = JSON.parse(result); } catch { result = null; }
    }
    res.json({ ok: true, task: { ...task, result } });
  } catch (err) {
    res.status(500).json({ error: 'Kan sync-taak niet ophalen.' });
  }
});

router.get('/status/:id', async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!repo) return res.status(404).json({ error: 'Repo niet gevonden' });

    const status = await repoStatusWithNode(pool, repo);
    const data = isRepoLocal(repo) ? await getRepoDataAsync(repo.path) : await nodeRepoData(pool, repo.id);
    const cleanRemote = require('../../lib/git').cleanRemoteUrl(status.remote);
    status.remote = cleanRemote;

    res.json({ ...repo, ...status, gitData: data });
  } catch (err) {
    res.status(500).json({ error: 'Status niet beschikbaar.' });
  }
});

// Status refresh for the dashboard (git fetch is throttled via GIT_FETCH_INTERVAL)
const refreshCache = new Map();

router.get('/refresh', async (req, res) => {
  try {
    // Check authentication - needed for direct API access
    if (!req.session.user) {
      return res.status(401).json({ error: 'Niet ingelogd.', needsLogin: true });
    }

    const cacheKey = `refresh_${req.session.user.id}`;
    const forceRefresh = req.query.force === '1';
    const cached = refreshCache.get(cacheKey);
    const now = Date.now();
    if (!forceRefresh && cached && now - cached.time < GIT_FETCH_INTERVAL) {
      res.json({ repos: cached.data, fromCache: true });
      return;
    }

    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.session.user.id]);
    const accounts = await listAccountsMeta(pool, req.session.user.id);
    const accountById = new Map(accounts.map((a) => [a.id, a]));
    const offlineAgentRepoIds = await getOfflineAgentRepoIds(pool, req.session.user.id);
    const tagsByRepo = await getTagsForRepos(pool, repos.map((r) => r.id));

    const enriched = await Promise.all(repos.map(async (r) => {
      const st = await repoStatusWithNode(pool, r);
      const account = r.account_id ? accountById.get(r.account_id) : null;
      return {
        id: r.id, name: r.name, path: r.path, remote: r.remote, group_name: r.group_name || '',
        account,
        favorite: !!r.favorite,
        tags: tagsByRepo.get(r.id) || [],
        agentOffline: offlineAgentRepoIds.has(r.id),
        status: st.status, color: st.color, changes: st.changes, behindCount: st.behindCount,
        aheadCount: st.aheadCount, branch: st.branch, fetchedAt: st.fetchedAt || null,
      };
    }));

    refreshCache.set(cacheKey, { data: enriched, time: now });
    res.json({ repos: enriched, fromCache: false });
  } catch (err) {
    res.status(500).json({ error: 'Refresh mislukt.' });
  }
});

router.get('/view/:id', async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!repo) {
      req.flash('error', 'Repository niet gevonden.');
      return res.redirect('/repos');
    }

    const status = await repoStatusWithNode(pool, repo);
    const data = isRepoLocal(repo) ? await getRepoDataAsync(repo.path) : await nodeRepoData(pool, repo.id);

    const logs = await pool.query(
      'SELECT * FROM sync_logs WHERE repo_id = ? ORDER BY created_at DESC LIMIT 50',
      [req.params.id]
    );

    const accounts = await listAccountsMeta(pool, req.session.user.id);
    const currentAccount = repo.account_id ? accounts.find((a) => a.id === repo.account_id) : null;
    const tagsByRepo = await getTagsForRepos(pool, [repo.id]);

    // Laatste agent-taak + toewijzingsstatus tonen voor node-only repo's.
    let nodeTask = null;
    let nodeAssignment = null;
    if (!isRepoLocal(repo)) {
      const [task] = await pool.query(
        `SELECT id, action, status, result, created_at, started_at, completed_at
         FROM node_sync_queue WHERE repo_id = ? ORDER BY id DESC LIMIT 1`,
        [repo.id]
      );
      if (task) {
        let result = task.result;
        if (typeof result === 'string') {
          try { result = JSON.parse(result); } catch { result = null; }
        }
        nodeTask = { ...task, result };
      }
      const [assignment] = await pool.query(
        `SELECT node_id, last_status, last_error, last_synced, node_path
         FROM node_repos WHERE repo_id = ? ORDER BY last_synced DESC LIMIT 1`,
        [repo.id]
      );
      nodeAssignment = assignment || null;
    }

    const showConflict = !!(
      (nodeTask && nodeTask.status === 'failed' && isConflictResult(nodeTask.result))
      || (nodeAssignment && nodeAssignment.last_status === 'conflict')
    );

    res.render('repo-view', {
      repo: { ...repo, ...status },
      tags: tagsByRepo.get(repo.id) || [],
      logs,
      logEntries: data.logEntries,
      changedFiles: data.changedFiles,
      gitStatus: data.gitStatus,
      accounts,
      currentAccount,
      nodeTask,
      nodeAssignment,
      showConflict,
      repoIsLocal: isRepoLocal(repo),
      lang: req.session.user && req.session.user.language ? req.session.user.language : DEFAULT_LANG,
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

    if (!isRepoLocal(repo)) {
      const nodeDiff = await nodeRepoDiff(pool, repo.id, file);
      if (nodeDiff !== null) return res.json({ file, diff: nodeDiff });
    }

    const { token } = await getRepoToken(pool, repo);
    const diff = git(['diff', 'HEAD', '--', file], repo.path, GIT_TIMEOUT, { token })
      || git(['diff', '--staged', '--', file], repo.path, GIT_TIMEOUT, { token })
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
    // Alleen hex-commit-hashes toestaan: voorkomt argument-injectie in git-args.
    if (!commit || !/^[a-f0-9]{4,40}$/i.test(commit)) {
      return res.status(400).json({ error: 'Ongeldige of ontbrekende commit hash.' });
    }

    if (!isRepoLocal(repo)) {
      const nodeCommit = await nodeRepoCommit(pool, repo.id, commit);
      if (nodeCommit) return res.json(nodeCommit);
      return res.status(404).json({ error: 'Commit niet gevonden' });
    }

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

module.exports = router;
