'use strict';

const {
  ensureRepoPresent,
  configureIdentity,
  getBranch,
  hasUncommittedChanges,
  countCommits,
  getRepoStatusInternal,
  git,
} = require('../git/repo');
const { friendlyGitError } = require('../git/runner');
const { TaskAction } = require('../../lib/agent-protocol');

/**
 * Sync/clone/fetch/pull/push. Respecteert syncDirection (bidirectional|push|pull).
 * @returns {Promise<{success:boolean, status?:object, logs:Array, error?:string, details?:string}>}
 */
async function executeSyncTask(payload, runtime) {
  const { repoId, repoPath, commitMessage, action, syncDirection } = payload;
  const { gitCtx, emitProgress, config } = runtime;
  const logs = [];

  const emit = (msg, type = 'info') => {
    logs.push({ msg, type, timestamp: Date.now() });
    emitProgress(msg, type);
  };

  try {
    const prep = await ensureRepoPresent(payload, emit, gitCtx);
    if (prep) return { success: false, ...prep, logs };

    await configureIdentity(repoPath, gitCtx, config.gitUserName, config.gitUserEmail);

    const branch = await getBranch(repoPath, gitCtx);

    const doFetch = [TaskAction.SYNC, TaskAction.FETCH, TaskAction.CLONE].includes(action);
    const doPull = [TaskAction.SYNC, TaskAction.PULL, TaskAction.CLONE].includes(action) && syncDirection !== 'push';
    const doPush = [TaskAction.SYNC, TaskAction.PUSH, TaskAction.CLONE].includes(action) && syncDirection !== 'pull';

    // Commit lokale wijzigingen vóórdat we pullen. Anders weigert git de pull
    // met "Your local changes ... would be overwritten by merge" zodra de
    // remote dezelfde bestanden heeft aangepast. De server-sync doet dit al;
    // zonder deze stap faalt een divergente repo (achter + lokale wijzigingen)
    // zonder dat er ooit een merge of conflict-keuze aan te pas komt.
    if ((doPull || doPush) && await hasUncommittedChanges(repoPath, gitCtx)) {
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const msg = commitMessage || `auto-sync: ${now}`;
      await git(repoPath, ['add', '-A'], gitCtx);
      const commitResult = await git(repoPath, ['commit', '-m', msg], gitCtx);
      if (commitResult.success) {
        emit(`Committed: ${msg}`, 'success');
      } else {
        emit(`Could not commit local changes: ${friendlyGitError(commitResult.stderr, 'Commit failed')}`, 'warning');
      }
    }

    if (doFetch) {
      emit('Fetching from origin...', 'info');
      const fetchResult = await git(repoPath, 'fetch origin', gitCtx, gitCtx.longTimeout);
      if (!fetchResult.success) {
        return { success: false, error: friendlyGitError(fetchResult.stderr, 'Fetch failed'), details: fetchResult.stderr, logs };
      }
      emit('Fetch completed', 'success');
    }

    if (doPull) {
      const behindCount = await countCommits(repoPath, `${branch}..origin/${branch}`, gitCtx);

      if (behindCount > 0) {
        emit(`Pulling ${behindCount} commits from remote...`, 'info');
        let pullResult = await git(repoPath, ['pull', '--no-edit', '--no-rebase', 'origin', branch], gitCtx, gitCtx.longTimeout);
        if (!pullResult.success) {
          pullResult = await git(repoPath, ['pull', '--allow-unrelated-histories', '--no-edit', '--no-rebase', 'origin', branch], gitCtx, gitCtx.longTimeout);
        }
        if (!pullResult.success) {
          const conflictFiles = await git(repoPath, ['diff', '--name-only', '--diff-filter=U'], gitCtx);
          const files = conflictFiles.success && conflictFiles.stdout
            ? conflictFiles.stdout.split('\n').filter(Boolean)
            : [];
          const pullOutput = `${pullResult.stderr || ''}\n${pullResult.stdout || ''}`;
          // Git kan een pull ook blokkeren zonder echte unmerged bestanden,
          // bijvoorbeeld als lokale wijzigingen overschreven zouden worden.
          // Dat vraagt dezelfde gebruikerskeuze (ours/theirs), dus meld het
          // als conflict in plaats van als generieke pull-fout.
          const blockedByLocalChanges = /would be overwritten by merge|Please commit your changes or stash them|untracked working tree files would be overwritten/i.test(pullOutput);
          if (files.length || blockedByLocalChanges) {
            await git(repoPath, ['merge', '--abort'], gitCtx);
            runtime.onConflict(files);
            return {
              success: false,
              reason: 'conflict',
              error: 'Merge conflict',
              conflictFiles: files,
              details: pullResult.stderr,
              logs,
            };
          }
          return {
            success: false,
            reason: 'pull-failed',
            error: friendlyGitError(pullResult.stderr, 'Pull failed'),
            details: pullResult.stderr,
            logs,
          };
        }
        emit(`Merged ${behindCount} commits`, 'success');
      }
    }

    if (doPush) {
      const aheadAfterCount = await countCommits(repoPath, `origin/${branch}..${branch}`, gitCtx);

      if (aheadAfterCount > 0) {
        emit(`Pushing ${aheadAfterCount} commits...`, 'info');
        const pushResult = await git(repoPath, ['push', 'origin', branch], gitCtx, gitCtx.longTimeout);
        if (!pushResult.success) {
          return { success: false, error: friendlyGitError(pushResult.stderr, 'Push failed'), details: pushResult.stderr, logs };
        }
        emit(`Pushed ${aheadAfterCount} commits`, 'success');
      }
    }

    const status = await getRepoStatusInternal(repoPath, payload.remote, gitCtx);
    return { success: true, status, logs };
  } catch (err) {
    return { success: false, error: err.message, logs };
  }
}

module.exports = { executeSyncTask };
