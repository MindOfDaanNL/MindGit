'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { TextDecoder } = require('util');
const { isGitRepo } = require('./git');

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_DIRECTORY_ENTRIES = 2000;
const IGNORED_SEGMENTS = new Set(['.git']);

class FileEditorError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'FileEditorError';
    this.code = code;
    this.status = status;
  }
}

function fail(code, message, status) {
  throw new FileEditorError(code, message, status);
}

function relativeParts(value, { allowRoot = false } = {}) {
  if (typeof value !== 'string' || value.includes('\0')) {
    fail('INVALID_PATH', 'Ongeldig bestandspad.');
  }
  if (value === '' && allowRoot) return [];

  const normalized = value.replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    fail('INVALID_PATH', 'Gebruik een relatief pad binnen de repository.');
  }

  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || IGNORED_SEGMENTS.has(part.toLowerCase()))) {
    fail('INVALID_PATH', 'Dit pad is niet toegestaan.');
  }
  if (normalized.length > 2000 || parts.length > 100) {
    fail('INVALID_PATH', 'Het bestandspad is te lang.');
  }
  return parts;
}

async function getRepoRoot(repoPath) {
  if (!repoPath || !isGitRepo(repoPath)) {
    fail('NOT_GIT_REPO', 'Dit pad bevat geen Git-repository.', 409);
  }
  try {
    return await fs.promises.realpath(repoPath);
  } catch {
    fail('REPO_UNAVAILABLE', 'De repositorymap is niet beschikbaar.', 404);
  }
}

function assertInsideRoot(root, target) {
  const relative = path.relative(root, target);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    fail('INVALID_PATH', 'Dit pad valt buiten de repository.');
  }
}

async function walkPath(root, parts, { allowMissingLeaf = false } = {}) {
  let current = root;
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    assertInsideRoot(root, current);
    let stat;
    try {
      stat = await fs.promises.lstat(current);
    } catch (err) {
      if (allowMissingLeaf && i === parts.length - 1 && err.code === 'ENOENT') return { target: current, exists: false };
      if (err.code === 'ENOENT') fail('NOT_FOUND', 'Bestand of map niet gevonden.', 404);
      throw err;
    }
    if (stat.isSymbolicLink()) fail('SYMLINK_NOT_ALLOWED', 'Bestanden via symlinks kunnen niet worden geopend.', 403);
    if (i < parts.length - 1 && !stat.isDirectory()) fail('NOT_DIRECTORY', 'Een onderdeel van het pad is geen map.', 400);
  }
  return { target: current, exists: true };
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function fileMetadata(relativePath, stat) {
  return {
    path: relativePath,
    size: stat.size,
    modifiedAt: stat.mtime.toISOString(),
  };
}

async function listDirectory(repoPath, relativePath = '', offset = 0) {
  const root = await getRepoRoot(repoPath);
  const parts = relativeParts(relativePath, { allowRoot: true });
  const { target } = parts.length ? await walkPath(root, parts) : { target: root };
  const dirStat = await fs.promises.lstat(target);
  if (!dirStat.isDirectory()) fail('NOT_DIRECTORY', 'Het geselecteerde pad is geen map.');

  const entries = [];
  const items = await fs.promises.readdir(target, { withFileTypes: true });
  for (const item of items) {
    if (item.name.toLowerCase() === '.git') continue;
    const itemPath = path.join(target, item.name);
    let stat;
    try {
      stat = await fs.promises.lstat(itemPath);
    } catch {
      continue;
    }

    let type = 'other';
    if (stat.isDirectory()) type = 'directory';
    else if (stat.isFile()) type = 'file';
    else if (stat.isSymbolicLink()) type = 'symlink';

    const rel = [...parts, item.name].join('/');
    entries.push({
      ...fileMetadata(rel, stat),
      name: item.name,
      type,
      hidden: item.name.startsWith('.'),
    });
  }

  entries.sort((a, b) => {
    const aDir = a.type === 'directory' ? 0 : 1;
    const bDir = b.type === 'directory' ? 0 : 1;
    return aDir - bDir || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  const safeOffset = Number.isSafeInteger(Number(offset)) && Number(offset) > 0 ? Number(offset) : 0;
  return {
    path: parts.join('/'),
    parent: parts.length ? parts.slice(0, -1).join('/') : null,
    entries: entries.slice(safeOffset, safeOffset + MAX_DIRECTORY_ENTRIES),
    offset: safeOffset,
    hasMore: safeOffset + MAX_DIRECTORY_ENTRIES < entries.length,
    total: entries.length,
  };
}

async function readFile(repoPath, relativePath) {
  const root = await getRepoRoot(repoPath);
  const parts = relativeParts(relativePath);
  const { target } = await walkPath(root, parts);
  const noFollow = fs.constants.O_NOFOLLOW || 0;
  let handle;
  try {
    handle = await fs.promises.open(target, fs.constants.O_RDONLY | noFollow);
    const stat = await handle.stat();
    if (!stat.isFile()) fail('NOT_FILE', 'Dit item is geen normaal bestand.');
    if (stat.size > MAX_FILE_BYTES) fail('FILE_TOO_LARGE', 'Bestanden groter dan 1 MB zijn alleen-lezen.', 413);
    const buffer = await handle.readFile();
    if (buffer.includes(0)) fail('BINARY_FILE', 'Dit lijkt een binair bestand en kan niet als tekst worden geopend.', 415);
    let content;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      fail('BINARY_FILE', 'Dit bestand is geen geldige UTF-8-tekst en kan niet worden bewerkt.', 415);
    }
    return { ...fileMetadata(parts.join('/'), stat), content, hash: sha256(buffer), editable: true };
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

function validateContent(content) {
  if (typeof content !== 'string') fail('INVALID_CONTENT', 'Bestandsinhoud moet tekst zijn.');
  const buffer = Buffer.from(content, 'utf8');
  if (buffer.length > MAX_FILE_BYTES) fail('FILE_TOO_LARGE', 'Bestanden mogen maximaal 1 MB groot zijn.', 413);
  if (buffer.includes(0)) fail('BINARY_FILE', 'Binaire inhoud kan niet via de editor worden opgeslagen.', 415);
  return buffer;
}

async function writeFile(repoPath, relativePath, content, expectedHash) {
  if (typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/i.test(expectedHash)) {
    fail('VERSION_REQUIRED', 'Ververs het bestand voordat je wijzigingen opslaat.', 428);
  }
  const root = await getRepoRoot(repoPath);
  const parts = relativeParts(relativePath);
  const { target } = await walkPath(root, parts);
  const current = await readFile(repoPath, parts.join('/'));
  if (current.hash !== expectedHash) fail('FILE_CHANGED', 'Het bestand is intussen gewijzigd. Herlaad het om overschrijven te voorkomen.', 409);

  const buffer = validateContent(content);
  const stat = await fs.promises.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) fail('NOT_FILE', 'Alleen gewone bestanden kunnen worden bewerkt.');
  const temp = path.join(path.dirname(target), `.${path.basename(target)}.mindgit-${crypto.randomBytes(8).toString('hex')}.tmp`);
  assertInsideRoot(root, temp);

  let handle;
  try {
    handle = await fs.promises.open(temp, 'wx', stat.mode & 0o777);
    await handle.writeFile(buffer);
    await handle.sync();
    await handle.close();
    handle = null;

    const check = await readFile(repoPath, parts.join('/'));
    if (check.hash !== expectedHash) fail('FILE_CHANGED', 'Het bestand is intussen gewijzigd. Herlaad het om overschrijven te voorkomen.', 409);
    await fs.promises.rename(temp, target);
  } finally {
    if (handle) await handle.close().catch(() => {});
    await fs.promises.rm(temp, { force: true }).catch(() => {});
  }
  return readFile(repoPath, parts.join('/'));
}

async function createFile(repoPath, relativePath, content = '') {
  const root = await getRepoRoot(repoPath);
  const parts = relativeParts(relativePath);
  const buffer = validateContent(content);
  const parentParts = parts.slice(0, -1);
  const parent = parentParts.length ? await walkPath(root, parentParts) : { target: root };
  const parentStat = await fs.promises.lstat(parent.target);
  if (!parentStat.isDirectory()) fail('NOT_DIRECTORY', 'De doelmap bestaat niet.', 404);
  const target = path.join(parent.target, parts[parts.length - 1]);
  assertInsideRoot(root, target);

  let handle;
  let created = false;
  try {
    handle = await fs.promises.open(target, 'wx', 0o644);
    created = true;
    await handle.writeFile(buffer);
    await handle.sync();
  } catch (err) {
    if (created) await fs.promises.unlink(target).catch(() => {});
    if (err.code === 'EEXIST') fail('ALREADY_EXISTS', 'Er bestaat al een bestand met deze naam.', 409);
    throw err;
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
  return readFile(repoPath, parts.join('/'));
}

async function renameFile(repoPath, relativePath, newRelativePath) {
  const root = await getRepoRoot(repoPath);
  const sourceParts = relativeParts(relativePath);
  const destinationParts = relativeParts(newRelativePath);
  const { target: source } = await walkPath(root, sourceParts);
  const sourceStat = await fs.promises.lstat(source);
  if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) fail('NOT_FILE', 'Alleen gewone bestanden kunnen worden hernoemd.');

  const parentParts = destinationParts.slice(0, -1);
  const parent = parentParts.length ? await walkPath(root, parentParts) : { target: root };
  if (!(await fs.promises.lstat(parent.target)).isDirectory()) fail('NOT_DIRECTORY', 'De doelmap bestaat niet.', 404);
  const destination = path.join(parent.target, destinationParts[destinationParts.length - 1]);
  assertInsideRoot(root, destination);
  try {
    await fs.promises.lstat(destination);
    fail('ALREADY_EXISTS', 'Er bestaat al een bestand met deze naam.', 409);
  } catch (err) {
    if (err instanceof FileEditorError) throw err;
    if (err.code !== 'ENOENT') throw err;
  }
  await fs.promises.rename(source, destination);
  return { path: destinationParts.join('/') };
}

async function deleteFile(repoPath, relativePath, expectedHash) {
  if (typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/i.test(expectedHash)) {
    fail('VERSION_REQUIRED', 'Ververs het bestand voordat je het verwijdert.', 428);
  }
  const root = await getRepoRoot(repoPath);
  const parts = relativeParts(relativePath);
  const { target } = await walkPath(root, parts);
  const file = await readFile(repoPath, parts.join('/'));
  if (file.hash !== expectedHash) fail('FILE_CHANGED', 'Het bestand is intussen gewijzigd. Herlaad het voordat je het verwijdert.', 409);
  const stat = await fs.promises.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) fail('NOT_FILE', 'Alleen gewone bestanden kunnen worden verwijderd.');
  await fs.promises.unlink(target);
  return { path: parts.join('/') };
}

module.exports = {
  MAX_FILE_BYTES,
  MAX_DIRECTORY_ENTRIES,
  FileEditorError,
  relativeParts,
  listDirectory,
  readFile,
  writeFile,
  createFile,
  renameFile,
  deleteFile,
};
