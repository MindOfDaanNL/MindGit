'use strict';

require('dotenv').config();

const express = require('express');
const pool = require('../../db');
const {
  getUserGitHub,
  listAccountsMeta,
  getAccount,
  getDefaultAccount,
} = require('../../lib/settings');
const { apiRequest } = require('../../lib/github-api');
const {
  createNode,
  listNodes,
  updateNode,
  deleteNode,
  assignRepoToNode,
  unassignRepoFromNode,
  getNodeRepos,
} = require('../../lib/node');
const {
  scheduleSyncForNodeRepo,
  scheduleCloneForNodeRepo,
  scheduleCreateForNodeRepo,
} = require('../../lib/sync-orchestrator');
const { requireAdmin } = require('../../lib/rbac');

const router = express.Router();

// --- Nodes (Agent Management) ---------------------------------------------

router.get('/nodes', async (req, res) => {
  try {
    const nodes = await listNodes(pool, req.session.user.id);
    const accounts = await listAccountsMeta(pool, req.session.user.id);
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [req.session.user.id]);

    const nodesWithRepos = await Promise.all(nodes.map(async (n) => {
      const nodeRepos = await getNodeRepos(pool, n.id);
      return { ...n, repos: nodeRepos };
    }));

    const nodeKey = req.session.pendingNodeKey || '';
    delete req.session.pendingNodeKey;

    res.render('nodes', { nodes: nodesWithRepos, accounts, repos, nodeKey });
  } catch (err) {
    console.error('Nodes page error:', err);
    res.render('nodes', { nodes: [], accounts: [], repos: [], nodeKey: '' });
  }
});

router.post('/nodes/add', requireAdmin, async (req, res) => {
  const { name, platform } = req.body;
  if (!name) {
    req.flash('error', 'Node naam is verplicht.');
    return res.redirect('/repos/nodes');
  }
  try {
    const node = await createNode(pool, req.session.user.id, name, platform);
    req.session.pendingNodeKey = node.nodeKey;
    req.flash('success', `Node "${name}" aangemaakt. Kopieer de Node Key hieronder.`);
    res.redirect('/repos/nodes');
  } catch (err) {
    req.flash('error', 'Node aanmaken mislukt: ' + (err.message || 'onbekend'));
    res.redirect('/repos/nodes');
  }
});

router.post('/nodes/:id/edit', requireAdmin, async (req, res) => {
  const { name, platform, defaultPath } = req.body;
  const projectenUser = String(req.body.projectenUser || '').trim();
  if ((req.body.projectenEnabled === 'on' && !projectenUser) || projectenUser.length > 100 || /\p{Cc}/u.test(projectenUser)) {
    req.flash('error', 'Vul een geldige systeemgebruiker voor Projecten CLI in.');
    return res.redirect('/repos/nodes');
  }
  try {
    await updateNode(pool, req.params.id, req.session.user.id, {
      name,
      platform,
      default_path: (defaultPath || '').trim() || null,
      projecten_enabled: req.body.projectenEnabled === 'on' ? 1 : 0,
      projecten_user: projectenUser,
    });
    req.flash('success', 'Node bijgewerkt.');
  } catch (err) {
    req.flash('error', 'Node bijwerken mislukt: ' + (err.message || 'onbekend'));
  }
  res.redirect('/repos/nodes');
});

router.post('/nodes/:id/projecten/:repoId/retry', requireAdmin, async (req, res) => {
  const [record] = await pool.query(`SELECT pr.status, pr.depends_on_task_id, q.status AS dependency_status, n.projecten_enabled FROM node_project_registrations pr
    JOIN nodes n ON n.id = pr.node_id JOIN repos r ON r.id = pr.repo_id
    LEFT JOIN node_sync_queue q ON q.id = pr.depends_on_task_id
    WHERE pr.node_id = ? AND pr.repo_id = ? AND n.user_id = ? AND r.user_id = ?`,
  [req.params.id, req.params.repoId, req.session.user.id, req.session.user.id]);
  if (!record || !record.projecten_enabled || !['failed', 'skipped'].includes(record.status)) {
    req.flash('error', 'Registratie kan niet opnieuw worden gestart.');
  } else if (record.depends_on_task_id && record.dependency_status !== 'done') {
    req.flash('error', 'De repositorytaak is niet geslaagd; herstel eerst de Git-taak.');
  } else {
    await pool.query("UPDATE node_project_registrations SET status = 'pending', error = NULL, depends_on_task_id = NULL WHERE node_id = ? AND repo_id = ? AND status IN ('failed','skipped')", [req.params.id, req.params.repoId]);
    req.flash('success', 'Projecten CLI-registratie opnieuw ingepland.');
  }
  res.redirect('/repos/nodes');
});

router.post('/nodes/:id/delete', requireAdmin, async (req, res) => {
  try {
    await deleteNode(pool, req.params.id, req.session.user.id);
    req.flash('success', 'Node verwijderd.');
  } catch (err) {
    req.flash('error', 'Node verwijderen mislukt.');
  }
  res.redirect('/repos/nodes');
});

router.post('/nodes/:id/assign-repo', requireAdmin, async (req, res) => {
  const { repoId, syncDirection, autoSync, nodePath } = req.body;
  if (!repoId) {
    req.flash('error', 'Repository is verplicht.');
    return res.redirect('/repos/nodes');
  }
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [repoId, req.session.user.id]);
    if (!repo) {
      req.flash('error', 'Repository niet gevonden.');
      return res.redirect('/repos/nodes');
    }
    const [node] = await pool.query('SELECT * FROM nodes WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!node) {
      req.flash('error', 'Node niet gevonden.');
      return res.redirect('/repos/nodes');
    }
    await assignRepoToNode(pool, node.id, repo.id, syncDirection, autoSync === 'on', nodePath);
    req.flash('success', `Repository "${repo.name}" toegewezen aan node "${node.name}".`);
  } catch (err) {
    req.flash('error', 'Toewijzing mislukt: ' + (err.message || 'onbekend'));
  }
  res.redirect('/repos/nodes');
});

router.post('/nodes/:id/clone-repo/:repoId', async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.repoId, req.session.user.id]);
    if (!repo) return res.status(404).json({ error: 'Repo niet gevonden' });

    const [node] = await pool.query('SELECT * FROM nodes WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!node) return res.status(404).json({ error: 'Node niet gevonden' });

    await scheduleCloneForNodeRepo(node.id, repo.id);
    res.json({ ok: true, queued: true });
  } catch (err) {
    res.status(500).json({ error: 'Clone inplannen mislukt.' });
  }
});

router.post('/nodes/:id/create-repo', async (req, res) => {
  const { repoName, description, isPrivate, nodePath, accountId, groupName } = req.body;

  if (!repoName || !nodePath) {
    req.flash('error', 'Repository naam en pad op de node zijn verplicht.');
    return res.redirect('/repos/nodes');
  }

  try {
    const [node] = await pool.query('SELECT * FROM nodes WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!node) {
      req.flash('error', 'Node niet gevonden.');
      return res.redirect('/repos/nodes');
    }

    let token, githubUser, account_id_for_repo = null;

    if (accountId) {
      const acc = await getAccount(pool, parseInt(accountId, 10), req.session.user.id);
      if (!acc || !acc.token) {
        req.flash('error', 'Geselecteerd GitHub account is ongeldig.');
        return res.redirect('/repos/nodes');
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
      req.flash('error', 'Stel eerst een GitHub account in.');
      return res.redirect('/repos/nodes');
    }

    const created = await apiRequest('POST', '/user/repos', token, {
      name: repoName,
      description: description || `Repo: ${repoName}`,
      private: !!isPrivate,
    });

    const remoteShort = `${githubUser}/${repoName}`;

    const result = await pool.query(
      'INSERT INTO repos (user_id, account_id, name, path, remote, group_name) VALUES (?, ?, ?, ?, ?, ?)',
      [req.session.user.id, account_id_for_repo, repoName, nodePath, remoteShort, groupName || '']
    );
    const repoId = result.insertId;

    await assignRepoToNode(pool, node.id, repoId, 'bidirectional', false, nodePath);
    await scheduleCreateForNodeRepo(node.id, repoId);

    req.flash('success', `Repository "${repoName}" wordt aangemaakt op node "${node.name}". ${created.html_url || ''}`);
  } catch (err) {
    console.error('Create repo on node error:', err);
    req.flash('error', 'Repo aanmaken op node mislukt: ' + (err.message || 'onbekend'));
  }
  res.redirect('/repos/nodes');
});

router.post('/nodes/:id/unassign-repo/:repoId', requireAdmin, async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.repoId, req.session.user.id]);
    if (!repo) {
      req.flash('error', 'Repository niet gevonden.');
      return res.redirect('/repos/nodes');
    }
    const [node] = await pool.query('SELECT * FROM nodes WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!node) {
      req.flash('error', 'Node niet gevonden.');
      return res.redirect('/repos/nodes');
    }
    await unassignRepoFromNode(pool, node.id, repo.id);
    req.flash('success', `Repository "${repo.name}" losgekoppeld van node "${node.name}".`);
  } catch (err) {
    req.flash('error', 'Loskoppelen mislukt.');
  }
  res.redirect('/repos/nodes');
});

router.post('/nodes/:id/sync-repo/:repoId', async (req, res) => {
  try {
    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [req.params.repoId, req.session.user.id]);
    if (!repo) return res.status(404).json({ error: 'Repo niet gevonden' });

    const [node] = await pool.query('SELECT * FROM nodes WHERE id = ? AND user_id = ?', [req.params.id, req.session.user.id]);
    if (!node) return res.status(404).json({ error: 'Node niet gevonden' });

    await scheduleSyncForNodeRepo(node.id, repo.id, 'sync');
    res.json({ ok: true, queued: true });
  } catch (err) {
    res.status(500).json({ error: 'Sync inplannen mislukt.' });
  }
});

module.exports = router;
