'use strict';

const { spawnSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

/**
 * Tokenizeer een git-commando string naar een veilige args-array.
 * Ondersteunt dubbele en enkele aanhalingstekens (zoals shell-quoting),
 * maar de executie zelf gebeurt ZONDER shell (spawnSync shell:false),
 * dus command-injection via paden is niet mogelijk.
 */
function tokenize(cmd) {
  const args = [];
  let i = 0;
  const len = cmd.length;
  while (i < len) {
    while (i < len && /\s/.test(cmd[i])) i++;
    if (i >= len) break;
    let token = '';
    let quote = null;
    while (i < len) {
      const ch = cmd[i];
      if (quote) {
        if (ch === quote) {
          quote = null;
          i++;
          continue;
        }
        token += ch;
        i++;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
      } else if (/\s/.test(ch)) {
        break;
      } else {
        token += ch;
        i++;
      }
    }
    args.push(token);
  }
  return args;
}

/**
 * Bouw een Basic auth header voor Git HTTPS operaties zonder het token
 * permanent in de remote URL op te slaan.
 */
function buildAuthArgs(token) {
  if (!token) return [];
  const auth = Buffer.from(`${token}:x-oauth-basic`).toString('base64');
  return ['-c', `http.extraHeader=Authorization: Basic ${auth}`];
}

/**
 * Voer een git-commando uit ZONDER shell.
 * cmd mag een string (wordt getokenizeerd) of een string[] zijn.
 * opts.token wordt gebruikt om een tijdelijke Authorization header mee te sturen.
 * Geeft getrimde stdout terug, of null bij falen.
 */
function git(cmd, cwd, timeout, opts) {
  opts = opts || {};
  const args = Array.isArray(cmd) ? cmd.slice() : tokenize(String(cmd));
  if (opts.token) {
    args.unshift(...buildAuthArgs(opts.token));
  }
  try {
    const result = spawnSync('git', args, {
      cwd,
      encoding: 'utf-8',
      timeout: timeout || 15000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    if (result.error || result.status !== 0) return null;
    return (result.stdout || '').trim();
  } catch (err) {
    return null;
  }
}

function isGitRepo(dir) {
  if (!dir || typeof dir !== 'string') return false;
  try {
    return fs.existsSync(path.join(dir, '.git'));
  } catch {
    return false;
  }
}

function getBranch(repoPath) {
  const branch = git('rev-parse --abbrev-ref HEAD', repoPath);
  return branch || 'main';
}

function hasUncommittedChanges(repoPath) {
  const status = git('status --porcelain', repoPath);
  return status !== null && status.length > 0;
}

function hasUnpushedCommits(repoPath, token) {
  const branch = getBranch(repoPath);
  const remote = git('remote get-url origin', repoPath);
  if (!remote) return false;
  git('fetch origin', repoPath, 15000, { token });
  const ahead = git(`rev-list --count origin/${branch}..${branch}`, repoPath);
  return ahead !== null && parseInt(ahead, 10) > 0;
}

function getRemoteShort(repoPath) {
  const remote = git('remote get-url origin', repoPath);
  if (!remote) return '';
  const match = remote.match(/github\.com[:/](.+?)(?:\.git)?$/);
  return match ? match[1] : '';
}

function cleanRemoteUrl(remoteRaw) {
  if (!remoteRaw) return '';
  return remoteRaw
    .replace(/https:\/\/[^@]+@github\.com\//, 'github.com/')
    .replace(/\.git$/, '');
}

function getRepoStatus(repoPath, token, opts) {
  opts = opts || {};
  if (!isGitRepo(repoPath)) {
    return { status: 'no-git', icon: '!', color: 'red', changes: 0, behindCount: 0, aheadCount: 0, branch: '', remote: '' };
  }

  const status = git('status --porcelain', repoPath);
  const changes = status ? status.split('\n').filter(Boolean).length : 0;

  const branch = getBranch(repoPath);
  const remoteRaw = git('remote get-url origin', repoPath);
  if (!remoteRaw) {
    return {
      status: changes > 0 ? 'changes-no-remote' : 'ok-no-remote',
      icon: '?',
      color: changes > 0 ? 'orange' : 'gray',
      changes, behindCount: 0, aheadCount: 0, branch, remote: '',
    };
  }

  const cleanRemote = cleanRemoteUrl(remoteRaw);

  let behindCount = 0, aheadCount = 0;

  if (!opts.skipFetch) {
    git('fetch origin', repoPath, 15000, { token });

    const behind = git(`rev-list --count ${branch}..origin/${branch}`, repoPath);
    const ahead = git(`rev-list --count origin/${branch}..${branch}`, repoPath);
    if (behind) behindCount = parseInt(behind, 10) || 0;
    if (ahead) aheadCount = parseInt(ahead, 10) || 0;
  }

  let color = 'green', icon = '\u2713', statusKey = 'clean';
  if (changes > 0 && behindCount > 0) { color = 'orange'; icon = '\u21C5'; statusKey = 'both'; }
  else if (changes > 0) { color = 'yellow'; icon = '\u2191'; statusKey = 'changes'; }
  else if (behindCount > 0) { color = 'cyan'; icon = '\u2193'; statusKey = 'behind'; }

  return {
    status: statusKey, icon, color,
    changes, behindCount, aheadCount, branch, remote: cleanRemote,
  };
}

function gitAsync(cmd, cwd, timeout, opts) {
  return new Promise((resolve) => {
    opts = opts || {};
    const args = Array.isArray(cmd) ? cmd.slice() : tokenize(String(cmd));
    if (opts.token) args.unshift(...buildAuthArgs(opts.token));
    const proc = spawn('git', args, {
      cwd,
      encoding: 'utf-8',
      timeout: timeout || 15000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => { stdout += d; });
    proc.stderr.on('data', (d) => { stderr += d; });
    proc.on('close', (code) => resolve(code === 0 ? stdout.trim() : null));
    proc.on('error', () => resolve(null));
  });
}

async function getRepoStatusAsync(repoPath, token, opts) {
  opts = opts || {};
  if (!isGitRepo(repoPath)) {
    return { status: 'no-git', icon: '!', color: 'red', changes: 0, behindCount: 0, aheadCount: 0, branch: '', remote: '' };
  }

  const [statusOut, branch, remoteRaw] = await Promise.all([
    gitAsync('status --porcelain', repoPath),
    gitAsync('rev-parse --abbrev-ref HEAD', repoPath),
    gitAsync('remote get-url origin', repoPath),
  ]);

  const changes = statusOut ? statusOut.split('\n').filter(Boolean).length : 0;
  const resolvedBranch = branch || 'main';

  if (!remoteRaw) {
    return {
      status: changes > 0 ? 'changes-no-remote' : 'ok-no-remote',
      icon: '?',
      color: changes > 0 ? 'orange' : 'gray',
      changes, behindCount: 0, aheadCount: 0, branch: resolvedBranch, remote: '',
    };
  }

  const cleanRemote = cleanRemoteUrl(remoteRaw);
  let behindCount = 0, aheadCount = 0;

  if (!opts.skipFetch) {
    await gitAsync('fetch origin', repoPath, 15000, { token });

    const [behind, ahead] = await Promise.all([
      gitAsync(`rev-list --count ${resolvedBranch}..origin/${resolvedBranch}`, repoPath),
      gitAsync(`rev-list --count origin/${resolvedBranch}..${resolvedBranch}`, repoPath),
    ]);
    if (behind) behindCount = parseInt(behind, 10) || 0;
    if (ahead) aheadCount = parseInt(ahead, 10) || 0;
  }

  let color = 'green', icon = '\u2713', statusKey = 'clean';
  if (changes > 0 && behindCount > 0) { color = 'orange'; icon = '\u21C5'; statusKey = 'both'; }
  else if (changes > 0) { color = 'yellow'; icon = '\u2191'; statusKey = 'changes'; }
  else if (behindCount > 0) { color = 'cyan'; icon = '\u2193'; statusKey = 'behind'; }

  return {
    status: statusKey, icon, color,
    changes, behindCount, aheadCount, branch: resolvedBranch, remote: cleanRemote,
  };
}

function getRepoData(repoPath) {
  if (!isGitRepo(repoPath)) return { gitStatus: '', changedFiles: '', logEntries: '' };

  const gitStatus = git('status --porcelain', repoPath) || '';
  const logEntries = git('log --oneline -20', repoPath) || '';

  let changedFiles = '';
  const headCommit = git('rev-parse HEAD', repoPath);
  if (headCommit) {
    const parent = git('rev-parse HEAD~1', repoPath);
    if (parent) {
      changedFiles = git(`diff --name-status ${parent}..${headCommit}`, repoPath) || '';
    }
    if (!changedFiles) {
      changedFiles = git('diff --name-status --staged', repoPath)
        || git('diff --name-status', repoPath) || '';
    }
  } else {
    changedFiles = git('diff --cached --name-status', repoPath) || '';
  }

  return { gitStatus, changedFiles, logEntries };
}

/**
 * Synchroniseer een enkele repo met zijn GitHub remote.
 *
 * @param {object} repo  - { id, name, path, remote }
 * @param {string} token - GitHub token
 * @param {object} [opts]
 * @param {object} [opts.io]   - Socket.IO instance voor live logs
 * @param {function} [opts.log] - async (repoId, action, message) => void  (naar DB)
 * @returns {Promise<{ok:boolean, reason?:string, logs:array}>}
 */
async function syncRepo(repo, token, opts) {
  opts = opts || {};
  const io = opts.io;
  const dbLog = opts.log || (async () => {});
  const p = repo.path;
  const name = repo.name;
  const repoId = repo.id;
  const logs = [];

  const emit = (msg, type) => {
    logs.push({ msg, type });
    if (io) io.to(`repo-${repoId}`).emit('sync-log', { msg, type });
  };

  if (!isGitRepo(p)) {
    emit(`[SKIP] ${name}: geen git repository`, 'warning');
    await dbLog(repoId, 'sync', 'SKIP: geen git repository');
    return { ok: false, reason: 'no-git', logs };
  }

  if (!repo.remote) {
    emit(`[SKIP] ${name}: geen remote ingesteld`, 'warning');
    await dbLog(repoId, 'sync', 'SKIP: geen remote');
    return { ok: false, reason: 'no-remote', logs };
  }

  // Remote altijd opslaan zonder token (veiligheid)
  const remoteUrl = `https://github.com/${repo.remote}.git`;
  const existingRemote = git('remote get-url origin', p);
  if (!existingRemote || !existingRemote.includes('github.com')) {
    if (existingRemote) git(['remote', 'remove', 'origin'], p);
    git(['remote', 'add', 'origin', remoteUrl], p);
  } else if (existingRemote.includes('@')) {
    git(['remote', 'set-url', 'origin', remoteUrl], p);
  }

  git(['config', 'user.email', 'mindframework@auto.sync'], p);
  git(['config', 'user.name', 'MindFramework Auto-Sync'], p);

  const branch = getBranch(p);

  if (hasUncommittedChanges(p)) {
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
    git(['add', '-A'], p);
    const commitMsg = opts.commitMessage || `auto-sync: ${now}`;
    const commitResult = git(['commit', '-m', commitMsg], p);
    if (commitResult !== null) {
      emit(`[COMMIT] ${name}: ${commitMsg}`, 'success');
      await dbLog(repoId, 'commit', commitMsg);
    }
  }

  git('fetch origin', p, 15000, { token });
  const behind = git(`rev-list --count ${branch}..origin/${branch}`, p);
  const behindCount = behind ? parseInt(behind, 10) : 0;

  if (behindCount > 0) {
    emit(`[PULL] ${name}: remote wijzigingen ophalen (${behindCount} commits)`, 'info');
    let pullResult = git(['pull', '--no-edit', '--no-rebase', 'origin', branch], p, 30000, { token });
    if (pullResult === null) {
      // Retry met --allow-unrelated-histories voor het geval de remote
      // een eigen initiële commit heeft (bv. GitHub README) die niet
      // gerelateerd is aan de lokale historie.
      pullResult = git(['pull', '--allow-unrelated-histories', '--no-edit', '--no-rebase', 'origin', branch], p, 30000, { token });
    }
    if (pullResult === null) {
      const conflictFiles = git(['diff', '--name-only', '--diff-filter=U'], p);
      if (conflictFiles) {
        emit(`[CONFLICT] ${name}: merge conflicten`, 'danger');
        git(['merge', '--abort'], p);
        await dbLog(repoId, 'sync', 'CONFLICT: merge conflicten');
        return { ok: false, reason: 'conflict', logs };
      }
      emit(`[ERROR] ${name}: pull mislukt`, 'danger');
      await dbLog(repoId, 'sync', 'ERROR: pull mislukt');
      return { ok: false, reason: 'pull-failed', logs };
    }
    emit(`[MERGED] ${name}: remote wijzigingen gemerged`, 'success');
    await dbLog(repoId, 'pull', `Merged ${behindCount} commits`);
  }

  const aheadAfter = git(`rev-list --count origin/${branch}..${branch}`, p);
  const aheadAfterCount = aheadAfter ? parseInt(aheadAfter, 10) : 0;

  if (aheadAfterCount > 0) {
    emit(`[PUSH] ${name}: ${aheadAfterCount} commits pushen...`, 'info');
    const pushResult = git(['push', 'origin', branch], p, 30000, { token });
    if (pushResult === null) {
      emit(`[ERROR] ${name}: push mislukt`, 'danger');
      await dbLog(repoId, 'sync', 'ERROR: push mislukt');
      return { ok: false, reason: 'push-failed', logs };
    }
    emit(`[PUSHED] ${name}: succesvol gepusht`, 'success');
    await dbLog(repoId, 'push', `Pushed ${aheadAfterCount} commits`);
  }

  if (aheadAfterCount === 0 && !hasUncommittedChanges(p) && behindCount === 0) {
    emit(`[UP-TO-DATE] ${name}`, 'muted');
    await dbLog(repoId, 'sync', 'UP-TO-DATE');
  }

  return { ok: true, logs };
}

module.exports = {
  git,
  gitAsync,
  tokenize,
  isGitRepo,
  getBranch,
  hasUncommittedChanges,
  hasUnpushedCommits,
  getRemoteShort,
  getRepoStatus,
  getRepoStatusAsync,
  getRepoData,
  syncRepo,
  cleanRemoteUrl,
};
