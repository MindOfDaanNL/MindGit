'use strict';

/** Load a repository owned by the active user and resolve its GitHub token. */
async function repoWithToken(pool, req, getRepoToken) {
  const repoId = Number(req.params && req.params.repoId);
  const userId = req.session && req.session.user && Number(req.session.user.id);
  if (!Number.isSafeInteger(repoId) || repoId <= 0 || !Number.isSafeInteger(userId) || userId <= 0) {
    return { repo: null, token: null };
  }

  const [repo] = await pool.query(
    'SELECT * FROM repos WHERE id = ? AND user_id = ?',
    [repoId, userId]
  );
  if (!repo) return { repo: null, token: null };

  const resolved = await getRepoToken(pool, repo);
  return { repo, token: resolved && resolved.token ? resolved.token : null };
}

module.exports = { repoWithToken };
