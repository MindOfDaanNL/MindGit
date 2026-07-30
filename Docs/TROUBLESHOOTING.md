# Troubleshooting

Common issues and how to fix them. Ordered by where in the lifecycle they pop up.

## Startup / boot

<details>
<summary><b>The server prints "[WAARSCHUWING] SESSION_SECRET is niet ingesteld"</b></summary>

You haven't set `SESSION_SECRET` in `.env`, or it's still the demo value. Generate a strong one:

```bash
openssl rand -hex 32
```

Paste it into `.env`. Restart.
</details>

<details>
<summary><b>"TOKEN_ENCRYPTION_KEY is niet ingesteld in .env"</b></summary>

Generate the 32-byte key:

```bash
node scripts/generate-key.js
```

Paste the output into `.env` at `TOKEN_ENCRYPTION_KEY`. Restart.
</details>

<details>
<summary><b>"TOKEN_ENCRYPTION_KEY moet 32 bytes zijn, nu X bytes"</b></summary>

Your key is the wrong length. Accepted formats:

- hex — 64 chars (`/^[0-9a-f]+$/i`)
- base64 — 44 chars
- raw — exactly 32 chars

Use the value printed by `node scripts/generate-key.js` verbatim — don't trim or truncate it.
</details>

<details>
<summary><b>"ECONNREFUSED 127.0.0.1:3306"</b></summary>

MariaDB isn't running. Start it:

```bash
sudo systemctl start mariadb
sudo systemctl enable mariadb
```

Verify with `mysql -u your-user -p -e "SELECT 1"`.
</details>

<details>
<summary><b>"Access denied for user 'mindgit'@'localhost'"</b></summary>

The DB credentials in `.env` don't match the DB user. Recreate the user:

```bash
mysql -u root -p -e "
  DROP USER IF EXISTS 'mindgit'@'localhost';
  CREATE USER 'mindgit'@'localhost' IDENTIFIED BY 'your-password';
  GRANT ALL PRIVILEGES ON github.* TO 'mindgit'@'localhost';
  FLUSH PRIVILEGES;
"
```

Make sure `DB_PASSWORD` in `.env` matches.
</details>

<details>
<summary><b>"Unknown column 'account_id' in 'field list'" after upgrading</b></summary>

You upgraded the code but didn't run the migration. Run:

```bash
node scripts/migrate-accounts.js
```

This adds the `repos.account_id` column and creates the `github_accounts` table. Restart the server.
</details>

<details>
<summary><b>Port already in use</b></summary>

Either another process is using `PORT` (default 3050) or a stale MindGit instance is still running.

Find the process:

```bash
lsof -i :3050
# or
ss -tlnp | grep 3050
```

Kill it or change `PORT` in `.env`. If you used PM2:

```bash
pm2 stop MindGit
pm2 delete MindGit
# then restart
```
</details>

---

## Login

<details>
<summary><b>"Ongeldige inloggegevens" but my password is correct</b></summary>

Likely causes:

1. You haven't created the admin user yet — run the `node -e ... bcrypt ...` command from the install guide.
2. The user exists but with a different username. Check: `mysql -u root -p -e "USE github; SELECT id, username, LEFT(password,7) FROM users;"`
3. You hit the auth rate limit — wait 15 minutes or restart the server to reset it.
4. You changed `SESSION_SECRET` — that invalidates existing sessions, but login itself still works.
</details>

<details>
<summary><b>"Te veel inlogpogingen, probeer later opnieuw" even after one bad attempt</b></summary>

The auth limiter is keyed by IP. If you're behind a NAT/proxy, all users share an IP and accrue the limit together. To fix:

1. Set `app.set('trust proxy', 1)` in `server.js` so the limiter sees the real client IP (only safe behind a trusted proxy).
2. Or restart the server to flush the in-memory rate-limit state.
3. Or bump `max` in `authLimiter` for development.
</details>

---

## Repositories and sync

<details>
<summary><b>Sync fails with "401 Unauthorized"</b></summary>

The GitHub token for the repo's bound account is invalid, expired, or has insufficient scopes. Fix:

1. Open **Instellingen**.
2. Click **Bewerken** on the account the failing repo is bound to (check the `@username` badge on the dashboard card).
3. Generate a new PAT at <https://github.com/settings/tokens> with the `repo` scope.
4. Paste it into **Nieuwe token**, save.
5. Sync again.

If the repo isn't bound to any account (shows "Geen (legacy fallback)" in the repo view), you need to either bind an account or update the legacy/global token.
</details>

<details>
<summary><b>Sync fails with "404 Not Found" on push</b></summary>

The remote repo doesn't exist on GitHub. This usually happens if you deleted the GitHub repo manually and the dashboard still has the old remote. Fix:

1. Re-create the remote repo on GitHub (or use a different name).
2. Open the repo's view → update the `remote` field to `owner/newrepo`.
3. Or remove the dashboard entry and re-add it.
</details>

<details>
<summary><b>Sync stops with "[CONFLICT]" and shows merge conflict files</b></summary>

A merge couldn't auto-resolve. From the repo-view page, choose a strategy:

- **Gebruik mijn versie (ours)** — keep local files for every conflicted file
- **Gebruik remote versie (theirs)** — keep the remote version for every conflicted file
- **Afbreken** — abort the merge entirely (manual resolution needed)

If `ours` / `theirs` still fails (e.g. delete/modify conflicts), the API endpoint falls back to per-file `git checkout --ours/--theirs` and stages each file separately. The error message will tell you which file couldn't be resolved.
</details>

<details>
<summary><b>Push fails with "Updates were rejected because the remote contains work"</b></summary>

A previous sync was interrupted before the pull could complete. Trigger another sync — the `lib/git.js#syncRepo` pipeline pulls first, then pushes. If you keep hitting this, check for a stuck merge state:

```bash
cd <repo-path>
git status
git merge --abort  # to clear the stuck state
```
</details>

<details>
<summary><b>Repo shows "no-git" even though it has a .git folder</b></summary>

MindGit checks `fs.existsSync(path.join(dir, '.git'))`. That works for repos with a standard directory layout. If you have a worktree, submodule or a bare repo, `.git` might be a file (not a folder) — but `existsSync` handles both. More likely: the path in the DB is wrong. Open the repo view and check the displayed path matches reality.
</details>

<details>
<summary><b>"Pad valt buiten de toegestane mappen" when adding a repo</b></summary>

The path isn't inside `BROWSE_ROOTS`. Either:

1. Add the parent folder to `BROWSE_ROOTS` in `.env` (comma-separated), restart the server, and retry.
2. Or move the repo into an already-whitelisted folder.
</details>

---

## Folder browser

<details>
<summary><b>"Toegang geweigerd: pad buiten toegestane mappen"</b></summary>

Same cause as above — the requested path is outside `BROWSE_ROOTS`. Check `.env`:

```
BROWSE_ROOTS=/home/me,/var/repos
```

Any path you want to browse must be inside one of those roots. `/home/me/projects/foo` works; `/opt/foo` doesn't unless `/opt/foo` is added.
</details>

<details>
<summary><b>The browser shows an empty folder even though the folder has files</b></summary>

MindGit hides dotfiles (anything starting with `.`) except `.git`. If your folder contains only dotfiles, it'll look empty. Run `ls -la` on the server to double-check what's there.
</details>

<details>
<summary><b>Clicking a folder doesn't update the input field</b></summary>

Single-click selects (highlights) the folder, double-click navigates into it. To use the clicked folder as the path, click once then press **Selecteren** at the bottom of the browser.
</details>

---

## Accounts

<details>
<summary><b>"Account toevoegen mislukt: Duplicate entry '1-Persoonlijk'"</b></summary>

Each (user, label) pair must be unique — you already have an account with that label. Either rename the existing one via **Bewerken** or pick a different label for the new one.
</details>

<details>
<summary><b>After deleting an account, some repos no longer sync</b></summary>

Those repos were bound to the deleted account. The FK set `account_id = NULL`, so they now fall back to:

1. `users.github_token_encrypted` (legacy)
2. `settings.token` (global)

If both are empty, sync will say "401". Open each affected repo's view and use the Account & groep form to bind a different account.
</details>

<details>
<summary><b>Auto-detect picks the wrong account when adding a repo</b></summary>

Auto-detect matches the remote owner (the part before `/` in `owner/repo`) against your accounts' `github_user` field. If you have two accounts with the same GitHub username, the first one wins. Explicitly pick an account from the dropdown instead.
</details>

## Language / i18n

<details>
<summary><b>Taal wijzigen werkt niet / Language switch doesn't stick</b></summary>

The language is saved per user in the `users.language` column and loaded into the session on login. If the switch doesn't persist:

1. Check the browser dev tools Network tab — `POST /api/settings/language` should return `{ "success": true, "data": { "language": "en" } }`.
2. Log out and back in — the language is re-loaded from the DB at login. If it resets, the DB column wasn't updated.
3. If you see `Unknown column 'language' in 'field list'` in the PM2 logs, the auto-migration in `lib/seed.js` didn't run (or failed silently). Restart the server — the migration runs **before** `server.listen()` on every boot.
</details>

<details>
<summary><b>Nieuwe vertalingen worden niet getoond / New translations don't appear</b></summary>

You added the key to `lib/i18n.js` but the view still shows the old string. Restart the server — the dictionary is loaded once at startup and not hot-reloaded. After restart, hard-refresh the browser (Ctrl+F5) to clear any cached EJS output.
</details>

<details>
<summary><b>Client-side JS still shows hardcoded Dutch text</b></summary>

The `window.I18N` object is populated by `<%- i18nClient %>` in the header partial. If that's missing from the view's header, client-side strings won't be available. Check that `views/partials/header.ejs` includes:

```ejs
<script>window.I18N = <%- JSON.stringify(i18nClient) %>;</script>
```

(It should — all existing views extend the same header.)
</details>

---

## Socket.IO / live updates

<details>
<summary><b>The auto-sync console never updates, even though syncing works</b></summary>

Three likely causes:

1. **The Socket.IO connection didn't establish** — check the browser dev tools, Network → WS. If it's not connecting, your reverse proxy doesn't forward websockets. Add the `/socket.io/` upgrade block in Nginx (see [INSTALL.md](./INSTALL.md) Step 10).
2. **You didn't `join-repo`** — the repo-view page emits `socket.emit('join-repo', repoId)` on connect. Without that, you won't receive `sync-log` events for that specific repo.
3. **Same-site cookie blocked** — in production, `NODE_ENV=production` enables `sameSite=none; secure`. If you're not on HTTPS, the cookie is rejected and Socket.IO auth fails. Either run behind HTTPS or set `NODE_ENV` to something else for local dev.
</details>

<details>
<summary><b>Global watch works but per-repo auto-sync doesn't</b></summary>

Per-repo auto-sync (`auto-sync-start`) opens a 15s interval that runs only while the socket is connected. If you reload the page, the previous socket disconnects and the interval is cleared. Use the global watch page if you want something that survives page reloads.
</details>

---

## Performance

<details>
<summary><b>Server CPU spikes every 15 seconds</b></summary>

That's the global watch interval scanning all your repos. Each repo does `getRepoStatus()` which runs `git fetch` + `git rev-list`. For 50+ repos on spinning disks this is heavy. Mitigations:

1. Only use the global watch page when you actually need it — close it to stop the interval.
2. Reduce the interval frequency in `server.js` (`15000` ms → `30000` ms or `60000` ms).
3. Move repos onto SSD storage.
</details>

<details>
<summary><b>Dashboard takes a long time to load</b></summary>

`GET /repos` calls `getRepoStatus()` for every repo, which runs `git fetch` first. For N repos this is N fetches synchronously. Mitigations:

1. Move large repos off `BROWSE_ROOTS` so they aren't tracked by MindGit.
2. Use the API (`GET /api/repos`) and let the client lazy-fetch statuses for individual repos as needed.
3. TODO: add a cached-background mode (not yet implemented).
</details>

---

## Database

<details>
<summary><b>"Cannot add or update a child row: a foreign key constraint fails" during migration</b></summary>

This happens if the migration script tried to use `LAST_INSERT_ID()` across a connection pool (fixed in v1.1). If you have an old version of the script, update to the latest `main` and re-run. The new version uses the explicit `insertId` returned by the INSERT.
</details>

<details>
<summary><b>Encrypted tokens stop decrypting after a key change</b></summary>

You rotated `TOKEN_ENCRYPTION_KEY` without re-encrypting the existing tokens. As a workaround, restore the old key to verify access. There is no automation for rotations yet — manual SQL + a small Node script can do it. Until then: back up your DB and `.env` together, and don't rotate the key unless you must.
</details>

<details>
<summary><b>"Unknown database 'github'"</b></summary>

You haven't imported `schema.sql`. Run:

```bash
mysql -u root -p < schema.sql
```
</details>

---

## CLI

<details>
<summary><b><code>node github.js</code> shows "Token: niet ingesteld"</b></summary>

Run menu option 6 to set your GitHub PAT. It's saved into `github-repos.json` immediately. Never commit this file.
</details>

<details>
<summary><b>Watch mode exits immediately</b></summary>

`stdin` isn't a TTY (probably piping from another command). Run `node github.js` directly in a terminal — the keypress handler needs a real TTY.
</details>

---

## PM2

<details>
<summary><b>PM2 doesn't auto-restart on reboot</b></summary>

Run the startup command PM2 printed once:

```bash
pm2 startup
# run the command it prints, e.g.
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u your-user --hp /home/your-user
```

Then save the current process list:

```bash
pm2 save
```

Test by rebooting. If MindGit doesn't start, check `~/.pm2/logs/MindGit-error.log` for clues.
</details>

<details>
<summary><b>Logs are filling up the disk</b></summary>

PM2 by default keeps logs unbounded. Configure log rotation:

```bash
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 7
pm2 restart MindGit
```
</details>

---

## Still stuck?

1. Read the relevant doc: [INSTALL.md](./INSTALL.md), [CONFIGURATION.md](./CONFIGURATION.md), [SECURITY.md](./SECURITY.md), [MULTI_ACCOUNT.md](./MULTI_ACCOUNT.md), [API.md](./API.md), [CLI.md](./CLI.md), [ARCHITECTURE.md](./ARCHITECTURE.md)
2. Check the logs: `pm2 logs MindGit` (or stdout if running directly)
3. Check the browser dev tools: Network tab for failed requests, Console for JS errors, Application tab for missing cookies
4. Open a GitHub issue at <https://github.com/MindOfDaanNL/MindGit/issues> — include:
   - What you did (steps to reproduce)
   - What you expected
   - What actually happened (incl. error message, status code, log lines)
   - Your Node.js version, OS, and whether you're behind a reverse proxy
   - Relevant `.env` values with secrets redacted

---

Next: [FAQ in README](../README.md#-faq) · [GitHub Issues](https://github.com/MindOfDaanNL/MindGit/issues)