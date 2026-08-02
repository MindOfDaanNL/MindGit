const db = require('./db');
const git = require('./lib/git');
const { decrypt } = require('./lib/crypto');

(async () => {
  try {
    const [repo] = await db.query('SELECT * FROM repos WHERE id = 1');
    const acc = await db.query('SELECT * FROM github_accounts WHERE is_default=1 AND user_id=1 LIMIT 1');
    const token = acc[0] ? decrypt(acc[0].github_token_encrypted) : null;
    console.log('token', token ? 'OK' : 'null', '| repo:', repo.name, repo.path);
    const result = await git.syncRepo(repo, token, { log: async () => {} });
    console.log('RESULT ok=', result.ok, 'reason=', result.reason);
    console.log('LOGS:', JSON.stringify(result.logs));
  } catch (e) {
    console.error('EXCEPTION:', e.stack);
  } finally {
    if (db.end) db.end();
    process.exit(0);
  }
})();
