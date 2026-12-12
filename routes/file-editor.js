'use strict';

const express = require('express');
const pool = require('../db');
const fileEditor = require('../lib/file-editor');
const { isRepoLocal } = require('../lib/node-repo');
const {
  nodeListFiles,
  nodeReadFile,
  nodeWriteFile,
  nodeCreateFile,
  nodeRenameFile,
  nodeDeleteFile,
} = require('../lib/node-repo');
const { logSync } = require('../lib/db-helpers');
const { audit } = require('../lib/audit');

const router = express.Router();

async function loadRepo(req) {
  const [repo] = await pool.query(
    'SELECT * FROM repos WHERE id = ? AND user_id = ?',
    [req.params.id, req.session.user.id]
  );
  return repo || null;
}

function sendError(res, error) {
  const status = Number.isInteger(error && error.status) ? error.status : mapNodeErrorStatus(error && error.code);
  return res.status(status).json({
    ok: false,
    code: error && error.code ? error.code : 'FILE_OPERATION_FAILED',
    error: error && error.message ? error.message : 'Bestandsbewerking mislukt.',
  });
}

function mapNodeErrorStatus(code) {
  if (code === 'FILE_CHANGED' || code === 'ALREADY_EXISTS' || code === 'Agent busy with another task') return 409;
  if (code === 'AGENT_FEATURE_UNAVAILABLE') return 409;
  if (code === 'VERSION_REQUIRED') return 428;
  if (code === 'FILE_TOO_LARGE') return 413;
  if (code === 'BINARY_FILE') return 415;
  if (code === 'NOT_FOUND' || code === 'REPO_UNAVAILABLE') return 404;
  if (code === 'SYMLINK_NOT_ALLOWED' || code === 'INVALID_PATH') return 403;
  if (code === 'Agent is offline' || code === 'Node not connected') return 409;
  if (code === 'Node query timeout' || code === 'NODE_UNAVAILABLE') return 502;
  return 400;
}

async function localOrNode(repo, localOperation, nodeOperation) {
  if (isRepoLocal(repo)) return localOperation();
  const result = await nodeOperation();
  if (!result || !result.success) {
    const error = new Error(result && result.error ? result.error : 'De repository-agent is niet beschikbaar.');
    error.code = result && result.code ? result.code : (result && result.error ? result.error : 'NODE_UNAVAILABLE');
    throw error;
  }
  return result;
}

router.get('/files/:id', async (req, res) => {
  try {
    const repo = await loadRepo(req);
    if (!repo) return res.status(404).render('error', { statusCode: 404, message: 'Repository niet gevonden.' });
    res.render('files', { repo });
  } catch {
    res.status(500).render('error', { statusCode: 500, message: 'De bestandenwerkplek kon niet worden geladen.' });
  }
});

router.get('/files/:id/tree', async (req, res) => {
  try {
    const repo = await loadRepo(req);
    if (!repo) return res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Repository niet gevonden.' });
    const relativePath = typeof req.query.path === 'string' ? req.query.path : '';
    const offsetValue = Number.parseInt(req.query.offset, 10);
    const offset = Number.isSafeInteger(offsetValue) && offsetValue > 0 ? offsetValue : 0;
    const result = await localOrNode(
      repo,
      () => fileEditor.listDirectory(repo.path, relativePath, offset),
      () => nodeListFiles(pool, repo.id, relativePath, offset)
    );
    res.json({ ok: true, ...result });
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/files/:id/file', async (req, res) => {
  try {
    const repo = await loadRepo(req);
    if (!repo) return res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Repository niet gevonden.' });
    const relativePath = typeof req.query.path === 'string' ? req.query.path : '';
    const result = await localOrNode(
      repo,
      () => fileEditor.readFile(repo.path, relativePath),
      () => nodeReadFile(pool, repo.id, relativePath)
    );
    res.json(result.file ? { ok: true, file: result.file } : { ok: true, file: result });
  } catch (error) {
    sendError(res, error);
  }
});

router.put('/files/:id/file', async (req, res) => {
  try {
    const repo = await loadRepo(req);
    if (!repo) return res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Repository niet gevonden.' });
    const { path: relativePath, content, expectedHash } = req.body || {};
    const result = await localOrNode(
      repo,
      () => fileEditor.writeFile(repo.path, relativePath, content, expectedHash),
      () => nodeWriteFile(pool, repo.id, relativePath, content, expectedHash)
    );
    const file = result.file || result;
    await logSync(repo.id, 'file-edit', relativePath);
    await audit(req, 'repo.file.updated', { targetType: 'repo', targetId: repo.id, details: { path: relativePath } });
    res.json({ ok: true, file });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/files/:id/file', async (req, res) => {
  try {
    const repo = await loadRepo(req);
    if (!repo) return res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Repository niet gevonden.' });
    const { path: relativePath, content } = req.body || {};
    const result = await localOrNode(
      repo,
      () => fileEditor.createFile(repo.path, relativePath, content),
      () => nodeCreateFile(pool, repo.id, relativePath, content)
    );
    const file = result.file || result;
    await logSync(repo.id, 'file-create', relativePath);
    await audit(req, 'repo.file.created', { targetType: 'repo', targetId: repo.id, details: { path: relativePath } });
    res.status(201).json({ ok: true, file });
  } catch (error) {
    sendError(res, error);
  }
});

router.patch('/files/:id/file', async (req, res) => {
  try {
    const repo = await loadRepo(req);
    if (!repo) return res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Repository niet gevonden.' });
    const { path: relativePath, newPath } = req.body || {};
    const result = await localOrNode(
      repo,
      () => fileEditor.renameFile(repo.path, relativePath, newPath),
      () => nodeRenameFile(pool, repo.id, relativePath, newPath)
    );
    await logSync(repo.id, 'file-rename', `${relativePath} → ${newPath}`);
    await audit(req, 'repo.file.renamed', { targetType: 'repo', targetId: repo.id, details: { from: relativePath, to: newPath } });
    res.json({ ok: true, ...result });
  } catch (error) {
    sendError(res, error);
  }
});

router.delete('/files/:id/file', async (req, res) => {
  try {
    const repo = await loadRepo(req);
    if (!repo) return res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Repository niet gevonden.' });
    const relativePath = typeof req.query.path === 'string' ? req.query.path : '';
    const expectedHash = typeof req.query.hash === 'string' ? req.query.hash : '';
    const result = await localOrNode(
      repo,
      () => fileEditor.deleteFile(repo.path, relativePath, expectedHash),
      () => nodeDeleteFile(pool, repo.id, relativePath, expectedHash)
    );
    await logSync(repo.id, 'file-delete', relativePath);
    await audit(req, 'repo.file.deleted', { targetType: 'repo', targetId: repo.id, details: { path: relativePath } });
    res.json({ ok: true, ...result });
  } catch (error) {
    sendError(res, error);
  }
});

module.exports = router;
