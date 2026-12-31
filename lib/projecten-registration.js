'use strict';

const { dispatchQueryToNode } = require('./sync-orchestrator');
const { MessageType } = require('../agent/lib/agent-protocol');
const { logSync } = require('./db-helpers');
const { getGlobalSetting } = require('./settings');
const { registerProject } = require('./projecten');

async function registerLocalProject(pool, repo) {
  try {
    if (await getGlobalSetting(pool, 'PROJECTEN_ENABLED') !== '1') return { status: 'disabled' };
    const result = await registerProject({ name: repo.name, path: repo.path, category: repo.group_name, user: 'root' });
    await logSync(repo.id, 'projecten', `Hoofdserver: ${result.status}`);
    return { status: result.status };
  } catch (error) {
    await logSync(repo.id, 'projecten', `Hoofdserver: registratie mislukt — ${error.message}`);
    return { status: 'failed', error: error.message };
  }
}

async function scheduleNodeRegistration(pool, nodeId, repoId, dependency = null) {
  const [node] = await pool.query('SELECT projecten_enabled FROM nodes WHERE id = ?', [nodeId]);
  if (!node || !node.projecten_enabled) return false;
  await pool.query(`INSERT INTO node_project_registrations (node_id, repo_id, depends_on_task_id, status, error)
    VALUES (?, ?, ?, 'pending', NULL)
    ON DUPLICATE KEY UPDATE depends_on_task_id = VALUES(depends_on_task_id), status = 'pending', error = NULL`,
  [nodeId, repoId, dependency]);
  return true;
}

function supportsRegistration(capabilities) {
  try {
    const data = typeof capabilities === 'string' ? JSON.parse(capabilities) : capabilities;
    return Array.isArray(data?.features) && data.features.includes('projecten_registration');
  } catch { return false; }
}

async function processNodeRegistrations(pool, { dispatch = dispatchQueryToNode, log = logSync } = {}) {
  const registrations = await pool.query(`SELECT pr.node_id, pr.repo_id, pr.depends_on_task_id,
      n.status AS node_status, n.projecten_enabled, n.projecten_user, n.capabilities,
      nr.node_path, r.path, r.name, r.group_name, q.status AS dependency_status
    FROM node_project_registrations pr
    JOIN nodes n ON n.id = pr.node_id
    JOIN node_repos nr ON nr.node_id = pr.node_id AND nr.repo_id = pr.repo_id
    JOIN repos r ON r.id = pr.repo_id
    LEFT JOIN node_sync_queue q ON q.id = pr.depends_on_task_id
    WHERE pr.status = 'pending'
      AND (n.status = 'online' OR n.projecten_enabled = 0)
      AND (pr.depends_on_task_id IS NULL OR q.status IN ('done', 'failed') OR q.id IS NULL OR n.projecten_enabled = 0)
    ORDER BY pr.updated_at ASC LIMIT 50`);
  for (const item of registrations) {
    if (item.depends_on_task_id && ['queued', 'running'].includes(item.dependency_status)) continue;
    if (item.node_status !== 'online' && item.projecten_enabled) continue;
    const claim = await pool.query("UPDATE node_project_registrations SET status = 'running' WHERE node_id = ? AND repo_id = ? AND status = 'pending'", [item.node_id, item.repo_id]);
    if (!claim.affectedRows) continue;
    let status = 'failed';
    let error = '';
    try {
      if (!item.projecten_enabled) status = 'skipped';
      else if (item.depends_on_task_id && item.dependency_status !== 'done') error = 'Repositorytaak is niet geslaagd; registratie niet uitgevoerd.';
      else if (!supportsRegistration(item.capabilities)) error = 'Agent ondersteunt Projecten CLI-registratie niet; werk de agent bij.';
      else if (!item.projecten_user) error = 'Geen Projecten CLI-systeemgebruiker ingesteld voor deze node.';
      else {
        const result = await dispatch(item.node_id, MessageType.REGISTER_PROJECT, {
          repoId: item.repo_id, repoName: item.name, repoPath: item.node_path || item.path,
          category: item.group_name || '', targetUser: item.projecten_user,
        });
        if (result.success) status = 'success';
        else error = result.error || 'Registratie mislukt.';
      }
    } catch (err) { error = err.message; }
    await pool.query('UPDATE node_project_registrations SET status = ?, error = ? WHERE node_id = ? AND repo_id = ? AND status = ?',
      [status, error || null, item.node_id, item.repo_id, 'running']);
    await log(item.repo_id, 'projecten', `Node ${item.node_id}: ${status}${error ? ` — ${error}` : ''}`);
  }
}

module.exports = { registerLocalProject, scheduleNodeRegistration, processNodeRegistrations, supportsRegistration };
