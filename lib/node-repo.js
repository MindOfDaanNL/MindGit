'use strict';

// Hulp-functies om repos die (alleen) op een node bestaan te beheren vanuit het
// dashboard. Een node-only repo heeft een pad (repos.path / node_repos.node_path)
// dat op de SERVER niet bestaat; alle git-operaties (status/sync/branches) moeten
// dan naar de node gaan i.p.v. lokaal op de server.

const { isGitRepo } = require('./git');
const { getNodeTokenForRepo } = require('./node');
const {
  MessageType,
  createStatusPayload,
  createBranchesPayload,
  createSwitchBranchPayload,
} = require('../agent/lib/agent-protocol');
const { dispatchQueryToNode } = require('./sync-orchestrator');

/** Bestaat deze repo als git-repo op de server zelf? */
function isRepoLocal(repo) {
  try {
    return isGitRepo(repo && repo.path);
  } catch {
    return false;
  }
}

/** Eerste online node waar deze repo aan is toegewezen, of null. */
async function getOnlineNodeForRepo(pool, repoId) {
  const rows = await pool.query(
    `SELECT nr.node_id
     FROM node_repos nr
     JOIN nodes n ON n.id = nr.node_id
     WHERE nr.repo_id = ? AND n.status = 'online'
     ORDER BY nr.last_synced DESC
     LIMIT 1`,
    [repoId]
  );
  return rows[0] ? rows[0].node_id : null;
}

/** Zet een node-status om naar hetzelfde formaat als getRepoStatus (server-lokaal). */
function mapNodeStatus(s) {
  if (!s) return null;
  let color = 'green', icon = '\u2713';
  if (s.status === 'no-git') { color = 'red'; icon = '!'; }
  else if (s.changes > 0 && s.behindCount > 0) { color = 'orange'; icon = '\u21C5'; }
  else if (s.changes > 0) { color = 'yellow'; icon = '\u2191'; }
  else if (s.behindCount > 0) { color = 'cyan'; icon = '\u2193'; }
  return {
    status: s.status,
    icon,
    color,
    changes: s.changes || 0,
    behindCount: s.behindCount || 0,
    aheadCount: s.aheadCount || 0,
    branch: s.branch || '',
    remote: s.remote || '',
  };
}

/** Haal de git-status van een repo op via een online node (of null als dat niet kan). */
async function nodeRepoStatus(pool, repoId) {
  const nodeId = await getOnlineNodeForRepo(pool, repoId);
  if (!nodeId) return null;
  const t = await getNodeTokenForRepo(pool, nodeId, repoId);
  if (!t || !t.token) return null;
  const payload = createStatusPayload({
    id: repoId,
    path: t.repo.node_path || t.repo.path,
    remote: t.repo.remote,
  }, t.token);
  const res = await dispatchQueryToNode(nodeId, MessageType.GET_STATUS, payload);
  if (!res.success || !res.status) return null;
  return mapNodeStatus(res.status);
}

/** Haal de branch-lijst van een repo op via een online node. */
async function nodeRepoBranches(pool, repoId) {
  const nodeId = await getOnlineNodeForRepo(pool, repoId);
  if (!nodeId) return null;
  const t = await getNodeTokenForRepo(pool, nodeId, repoId);
  if (!t || !t.token) return null;
  const payload = createBranchesPayload({
    id: repoId,
    path: t.repo.node_path || t.repo.path,
  }, t.token);
  const res = await dispatchQueryToNode(nodeId, MessageType.GET_BRANCHES, payload);
  if (!res.success) return null;
  return { branches: res.branches || [], current: res.current || '' };
}

/** Wissel van branch op een online node. */
async function nodeSwitchBranch(pool, repoId, branch) {
  const nodeId = await getOnlineNodeForRepo(pool, repoId);
  if (!nodeId) return null;
  const t = await getNodeTokenForRepo(pool, nodeId, repoId);
  if (!t || !t.token) return null;
  const payload = createSwitchBranchPayload({
    id: repoId,
    path: t.repo.node_path || t.repo.path,
  }, t.token, branch);
  const res = await dispatchQueryToNode(nodeId, MessageType.SWITCH_BRANCH, payload);
  if (!res.success) return null;
  return { ok: true, current: res.current || branch };
}

module.exports = {
  isRepoLocal,
  getOnlineNodeForRepo,
  nodeRepoStatus,
  nodeRepoBranches,
  nodeSwitchBranch,
};