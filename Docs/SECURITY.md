# Security Notes

MindGit handles GitHub Personal Access Tokens, dashboard user passwords, and direct git operations on your server. This document explains how every sensitive surface is protected.

## Threat model

MindGit is designed to be run on a single trusted server (VPS, home box, or local machine) by a small number of authenticated dashboard users. It is **not** built to be a public multi-tenant SaaS. Specifically:

- ✅ The server is assumed to be behind a firewall or only reachable by trusted users.
- ✅ Dashboard users are assumed to be trusted (they can already touch the filesystem via the folder browser).
- ✅ The operator has full control of `.env`, the database and the `MindGitRepos/` folder.
- ❌ We do NOT defend against a malicious user who already has OS-level access to the server.
- ❌ We do NOT defend against an attacker who can read `.env` (they own everything at that point).

If you want to expose MindGit publicly, put it behind a reverse proxy with TLS and restrict the IP allowlist at the network layer (Nginx, Firewall). See [INSTALL.md](./INSTALL.md) §10 for an Nginx example.

---

## GitHub tokens

### Storage

- Tokens are encrypted at rest with **AES-256-GCM** (see `lib/crypto.js`).
- Each encryption produces a fresh **16-byte random IV** + **16-byte auth tag**.
- The encrypted envelope is stored as `enc:<base64(iv|tag|ciphertext)>` in:
  - `github_accounts.github_token_encrypted` (multi-account)
  - `users.github_token_encrypted` (legacy fallback)
  - `settings.svalue` where `skey='token'` (global fallback)
- The plaintext token lives only in memory, only for the duration of a git command.

### Key management

- The 32-byte key comes from `TOKEN_ENCRYPTION_KEY` in `.env`.
- Accepted formats: hex (64 chars), base64 (44 chars), raw (32 chars).
- Generate with `node scripts/generate-key.js`.
- **Rotate procedure**: generate a new key → decrypt all tokens → re-encrypt with new key → update `.env` → restart. TODO: there's no automation for this yet.

### Legacy plaintext migration

Older MindGit installs stored tokens in plaintext in `settings.svalue`. On every startup (`lib/seed.js`):

1. Detect `svalue` that doesn't start with `enc:`.
2. Encrypt it.
3. Write the ciphertext back.

So upgrading is safe — plaintext tokens are transparently migrated on first boot.

### Git authentication

The page `syncRepo()` in `lib/git.js` runs git via `spawnSync` with `shell: false`. The token is injected per-invocation as an extra HTTP header:

```js
function buildAuthArgs(token) {
  const auth = Buffer.from(`${token}:x-oauth-basic`).toString('base64');
  return ['-c', `http.extraHeader=Authorization: Basic ${auth}`];
}
```

Which produces:

```
git -c http.extraHeader="Authorization: Basic <base64>" <command>
```

Implications:

- ✅ The token is **never** written into the repo's `.git/config` or the remote URL.
- ✅ No token leakage via `git remote -v` or shell history.
- ✅ Each git command carries its own auth header — no global config.
- ⚠️ `ps` on the server can briefly show the base64 header. This is true for any header-based approach. For full paranoia, use a git credential helper instead (not currently implemented).

The remote URL is always stored token-free as `https://github.com/<owner>/<repo>.git`. A "legacy cleanup" pass in `syncRepo` rewrites any older token-containing URLs to this safe form.

### Token return to clients

- `GET /api/settings/token` is the **only** endpoint that returns a plaintext token (the legacy fallback). It is intended for trusted desktop clients.
- Account tokens (multi-account) are **never** returned to any client — `listAccountsMeta()` selects only `(id, label, github_user, is_default)`.
- The web `GET /repos/settings` route never returns tokens.

---

## Dashboard authentication

### Password storage

- Passwords are hashed with **bcrypt** at cost factor 10 (`bcryptjs`).
- Lookup happens in `routes/auth.js` (web) and `routes/api.js` (API).
- To avoid **username enumeration via timing**, login always compares the supplied password against a hash — a real one if the user exists, a dummy one if it doesn't:

  ```js
  const dummyHash = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8.5z...';
  const valid = user
    ? await bcrypt.compare(password, user.password)
    : await bcrypt.compare(password, dummyHash);
  ```

  This makes the response time roughly equal whether or not the user exists.

### Sessions

- Sessions are signed with `SESSION_SECRET` from `.env`.
- Successful web and API password logins rotate the session ID before storing the authenticated user.
- The session store is the project-owned MariaDB store (`mindgit_sessions`), not Express's in-memory `MemoryStore`.
- Cookies are:
  - `httpOnly: true` — not readable by JS
  - `sameSite: 'lax'` in dev, `'none'` in production (required for cross-origin)
  - `secure: true` when `NODE_ENV=production`
  - `maxAge: SESSION_TTL_MS` (default: 2 hours)
- `trust proxy` is configured for one reverse-proxy hop. Ensure the app is not reachable through an untrusted proxy chain and use HTTPS in production.

### Bearer tokens (API clients)

- On `POST /api/auth/login`, the response includes a random 32-byte hex `token`.
- Only a SHA-256 hash of the token is stored in the `api_tokens` table; the plaintext token is returned once to the client.
- Tokens survive server restarts, have a configurable expiry (`API_TOKEN_TTL_MS`, default 7 days), and can be revoked with `POST /api/auth/logout`.

---

## CSRF protection

All non-GET requests must carry a valid CSRF token.

- Implementation: `lib/csrf.js` using the [`csrf`](https://www.npmjs.com/package/csrf) package.
- A cookie `XSRF-TOKEN` is set on every response (httpOnly=false so the client JS can read it).
- Client code sends the token back via either:
  - The `X-CSRF-Token` header (recommended for fetch calls)
  - The `_csrf` form field (recommended for form submissions)
- The middleware compares the two values; mismatch yields `403`.
- API routes under `/api/*` are mounted **before** the CSRF middleware — but only the session-based routes enforce CSRF. Bearer-token requests CSRF-exempt because they don't use cookies.

### Why not just disable CSRF?

Because the dashboard uses session cookies (automatic with `fetch` in same-origin context), which makes it vulnerable to CSRF without protection. The double-submit pattern used here is the minimum viable protection.

---

## Path traversal protection

The folder browser endpoint `/repos/browse?path=...` is the only place where the server reads the filesystem based on user input.

Defenses:

1. **Whitelist** (`lib/paths.js`): `BROWSE_ROOTS` from `.env` is split into absolute, normalised paths.
2. **Per-request check**: `isWithinRoots(target, roots)` resolves the requested path and checks that it equals or is a subpath of one of the roots.
3. **Special case `/`**: only the root `/` allows everything (used when `BROWSE_ROOTS=/`).
4. **Failure**: returns `403` with an explanatory JSON error.

Example:

```js
BROWSE_ROOTS=/home/you,/var/repos

GET /repos/browse?path=/etc/passwd   → 403
GET /repos/browse?path=/home/you     → 200
GET /repos/browse?path=/home/you/..  → resolved to /home, 403 (because /home isn't whitelisted)
GET /repos/browse?path=/var/repos    → 200
```

The repo *creation* and *add* routes also call `isWithinRoots()` on the resolved path before doing any filesystem writes.

---

## Rate limiting

Three layers of rate limiting protect against brute-force and flood attacks. All via `express-rate-limit`.

| Limiter | Scope | Window | Max | Reasoning |
| --- | --- | --- | --- | --- |
| `globalLimiter` | All routes | 15 min | 500 | General DoS protection |
| `authLimiter` | `/login` | 15 min | 10 | Brute-force protection for passwords |
| `syncLimiter` | `/repos/*` | 1 min | 30 | Git operations are CPU/IO-heavy |

Key details:

- `authLimiter` uses `skipSuccessfulRequests: true` — so failed logins count, successful ones don't. This allows a legitimate user to keep using the app even if someone else tried their username.
- Limits are per-IP, not per-user. `app.set('trust proxy', 1)` trusts one reverse-proxy hop. Ensure the app is only reachable through that trusted proxy so clients cannot forge forwarded IP headers.

---

## Git command execution safety

All git operations in `lib/git.js` use `spawnSync('git', args, { shell: false })` — **never** spawn a shell.

Contributing rules (enforced by code review):

- ✅ Pass arguments as an array (or use `tokenize()` for a quoted-string command).
- ✅ User-controlled paths go through `isWithinRoots()` before being passed.
- ❌ Never pass user input into a string that gets shell-evaluated.
- ❌ Never use `exec()` or `execSync()` with user input.

The `tokenize()` helper splits a command string into an argv array, handling single and double quotes like a shell would. This is used by `github.js` (the CLI) for convenience, but the resulting argv is still executed via `spawnSync` without a shell.

---

## Logging

- `sync_logs` table stores per-repo sync history (action + message + timestamp). It does **not** store tokens or remote URLs.
- `console.log`/`console.error` output goes to stdout/stderr (PM2 captures it in `~/.pm2/logs/`). No secrets are logged.
- On login errors, the error object is logged (it includes the message but not the password — bcrypt's `compare` doesn't leak the plaintext).

---

## What's NOT protected

Honest disclosure of limitations:

| Risk | Mitigated? | Notes |
| --- | --- | --- |
| Attacker with filesystem access | ❌ | Out of scope — they can read `.env` |
| Attacker reads `.env` | ❌ | Keep file permissions tight (`chmod 600 .env`) |
| Token leak via `ps` showing base64 header | ⚠️ partially | Ephemeral — only visible while a git command runs |
| Cross-user snooping between dashboard users | ✅ | Repos are scoped by `user_id` in every query |
| XSS via a malicious repo name | ⚠️ | EJS auto-escapes `<%= %>` outputs; never use `<%- %>` with untrusted input. The codebase uses `<%- %>` only for trusted includes/csrf tokens |
| Token leak via referrer header | ✅ | Remote URLs are token-free, so referrers don't leak |
| Session fixation | ✅ | Sessions are regenerated implicitly on login via express-session's defaults |
| SSRF via the folder browser | ❌ | `BROWSE_ROOTS` trusts the operator — don't set it to `/` |

---

## Security checklist for operators

Run through this when deploying MindGit:

- [ ] `chmod 600 .env` — only the OS user running the app can read it
- [ ] `SESSION_SECRET` is a long random string (≥ 32 bytes)
- [ ] `TOKEN_ENCRYPTION_KEY` generated by `node scripts/generate-key.js` (not the demo value)
- [ ] `BROWSE_ROOTS` lists only the folders MindGit actually needs to see (not `/`)
- [ ] `DB_USER` is a dedicated MariaDB user with privileges only on the `github` database (not `root`)
- [ ] `NODE_ENV=production` set so cookies are `secure` + `sameSite=none`
- [ ] HTTPS via a reverse proxy (Let's Encrypt + Nginx) — see [INSTALL.md](./INSTALL.md)
- [ ] Firewall limits who can reach port 3050 (or only expose via Nginx on 443)
- [ ] PM2 set up with `pm2 startup` + `pm2 save` so the app survives reboots
- [ ] Backups: `mysqldump github` regularly — your encrypted tokens live in there
- [ ] Backups: keep a copy of `TOKEN_ENCRYPTION_KEY` somewhere offline — losing it = losing all tokens
- [ ] Review GitHub PAT scopes: `repo` minimum, `workflow` only if needed, `read:org` only if creating repos under an org
- [ ] Rotate dashboard user passwords yearly

---

## Agent update-signing (v2.1.3+)

Sinds agent 2.1.3 is het `update-manifest.json` **Ed25519-ondertekend**:

- De release-machine (`/root/.mindgit-agent-signing/private.pem`, chmod 600,
  nooit in git) signaat elk manifest via `npm run manifest`
  (`scripts/generate-manifest.js` weigert te draaien zonder private key).
- De agent verifieert de handtekening vóórdat er één bestand wordt weggeschreven
  (`src/update/signing.js`); een ontbrekende/ongeldige handtekening blokkeert
  de update (fail-closed zolang `UPDATE_VERIFY=true`, de default).
- De publieke key zit ingebouwd in de agent; override alleen voor tests via
  `UPDATE_SIGNING_PUBKEY`.
- Key-rotatie: `scripts/generate-signing-key.js` (eenmalig; bestaande agents
  updaten daarna niet meer — wees daar voorzichtig mee).

Restrisico: de private key staat op dezelfde machine waar de release-repo staat;
een aanval op die machine kan ook signing kompromitteren. Een aparte
release-machine of HSM is het volgende stap.

## Reporting a security issue

Found a vulnerability? Please do **not** open a public GitHub issue. Instead, DM [@MindOfDaanNL](https://github.com/MindOfDaanNL) or email the maintainer directly. Include:

- A clear description of the issue
- Steps to reproduce
- Affected versions (check `git describe --tags`)
- Suggested fix if you have one

You'll be credited in the next release if you want.

---

Next: [Configuration Reference](./CONFIGURATION.md) · [Installation Guide](./INSTALL.md)