'use strict';

const pool = require('../db');
const { getNodeTokenForRepo, queueSyncTask, getNextQueueTask, claimQueueTask, completeQueueTask, updateNodeRepoStatus } = require('./node');
const { getRepoToken } = require('./settings');
const { syncRepo, getRepoStatus, getRepoData } = require('./git');
const { logSync } = require('./db-helpers');
const { sendNotification } = require('./notify');
const { MessageType, TaskAction } = require('./agent-protocol');

let io = null;
const nodeSockets = new Map();
const pendingTasks = new Map();

function setSocketIO(socketIO) {
  io = socketIO;
}

function registerNodeSocket(nodeId, socket) {
  nodeSockets.set(nodeId, socket);
  socket.on('disconnect', () => {
    nodeSockets.delete(nodeId);
  });
}

function getNodeSocket(nodeId) {
  return nodeSockets.get(nodeId);
}

async function dispatchTaskToNode(nodeId, task) {
  const socket = getNodeSocket(nodeId);
  if (!socket) {
    return { success: false, error: 'Node not connected' };
  }

  const repo = task.repo;
  const { token, githubUser } = await getNodeTokenForRepo(pool, nodeId, repo.id);
  if (!token) {
    return { success: false, error: 'No token available for repo' };
  }

  const messageType = mapActionToMessageType(task.action);
  const payload = {
    repoId: repo.id,
    repoName: repo.name,
    repoPath: repo.path,
    remote: repo.remote,
    token,
    githubUser,
    commitMessage: task.commitMessage,
    action: task.action,
  };

  return new Promise((resolve) => {
    const correlationId = `task_${task.id}_${Date.now()}`;
    pendingTasks.set(correlationId, { resolve, task, startTime: Date.now() });

    const timeout = setTimeout(() => {
      pendingTasks.delete(correlationId);
      resolve({ success: false, error: 'Task dispatch timeout' });
    }, 30000);

    socket.once(`task_result_${correlationId}`, (result) => {
      clearTimeout(timeout);
      pendingTasks.delete(correlationId);
      resolve(result);
    });

    socket.emit('agent_task', createAgentMessage(messageType, payload, correlationId));
  });
}

function mapActionToMessageType(action) {
  switch (action) {
    case 'sync': return 'sync_repo';
    case 'fetch': return 'fetch_repo';
    case 'pull': return 'pull_repo';
    case 'push': return 'push_repo';
    default: return 'sync_repo';
  }
}

function createAgentMessage(type, payload, correlationId) {
  return {
    v: '1.0',
    type,
    payload,
    correlationId,
    timestamp: Date.now(),
  };
}

async function handleAgentTaskResult(nodeId, correlationId, result) {
  const pending = pendingTasks.get(correlationId);
  if (pending) {
    pending.resolve(result);
  }
}

async function processQueue() {
  try {
    const nodes = await pool.query('SELECT id FROM nodes WHERE status = ?', ['online']);
    for (const node of nodes) {
      const task = await getNextQueueTask(pool, node.id);
      if (!task) continue;

      const claimed = await claimQueueTask(pool, task.id, node.id);
      if (!claimed) continue;

      const [repo] = await pool.query('SELECT * FROM repos WHERE id = ?', [task.repo_id]);
      if (!repo) {
        await completeQueueTask(pool, task.id, node.id, false, { error: 'Repo not found' });
        continue;
      }

      const result = await dispatchTaskToNode(node.id, { ...task, repo });
      await completeQueueTask(pool, task.id, node.id, result.success, result);

      if (result.success && result.status) {
        await updateNodeRepoStatus(pool, node.id, repo.id, 'success', null);
        if (io) {
          io.to(`node-${node.id}`).emit('repo-status', { repoId: repo.id, ...result.status });
          io.to(`user-${repo.user_id}`).emit('node-repo-status', { nodeId: node.id, repoId: repo.id, ...result.status });
        }
      } else {
        await updateNodeRepoStatus(pool, node.id, repo.id, 'failed', result.error);
        await sendNotification(pool, repo.name, 'failed', `Node sync failed: ${result.error}`);
        if (io) {
          io.to(`node-${node.id}`).emit('repo-error', { repoId: repo.id, error: result.error });
        }
      }
    }
  } catch (err) {
    console.error('[SYNC ORCHESTRATOR] Queue processing error:', err);
  }
}

async function scheduleSyncForNodeRepo(nodeId, repoId, action, commitMessage, priority) {
  await queueSyncTask(pool, nodeId, repoId, action, commitMessage, priority);
}

async function scheduleSyncForAllNodes(repoId, action, commitMessage) {
  const assignments = await pool.query(
    `SELECT nr.node_id FROM node_repos nr
     JOIN nodes n ON n.id = nr.node_id
     WHERE nr.repo_id = ? AND n.status = 'online'`,
    [repoId]
  );

  for (const { node_id } of assignments) {
    await queueSyncTask(pool, node_id, repoId, action, commitMessage, 5);
  }
}

async function triggerAutoSync() {
  const assignments = await pool.query(
    `SELECT nr.node_id, nr.repo_id FROM node_repos nr
     JOIN nodes n ON n.id = nr.node_id
     WHERE nr.auto_sync = 1 AND n.status = 'online'`
  );

  for (const { node_id, repo_id } of assignments) {
    await queueSyncTask(pool, node_id, repo_id, 'sync', null, 10);
  }
}

function broadcastToNode(nodeId, event, data) {
  const socket = getNodeSocket(nodeId);
  if (socket) {
    socket.emit(event, data);
  }
}

function broadcastToUser(userId, event, data) {
  if (io) {
    io.to(`user-${userId}`).emit(event, data);
  }
}

function broadcastToRepoRoom(repoId, event, data) {
  if (io) {
    io.to(`repo-${repoId}`).emit(event, data);
  }
}

module.exports = {
  setSocketIO,
  registerNodeSocket,
  getNodeSocket,
  dispatchTaskToNode,
  handleAgentTaskResult,
  processQueue,
  scheduleSyncForNodeRepo,
  scheduleSyncForAllNodes,
  triggerAutoSync,
  broadcastToNode,
  broadcastToUser,
  broadcastToRepoRoom,
};