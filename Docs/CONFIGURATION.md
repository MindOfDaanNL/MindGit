# Configuration Reference

Everything you can configure in MindGit lives in the `.env` file. Copy the example:

```bash
cp .env.example .env
```

## Environment variables

### Database (MariaDB / MySQL)

| Variable | Default | Example | Description |
| --- | --- | --- | --- |
| `DB_HOST` | `localhost` | `localhost` | Database host |
| `DB_PORT` | `3306` | `3306` | Database port |
| `DB_USER` | `github` | `mindgit` | Database user |
| `DB_PASSWORD` | *(empty)* | `a3b2...` | Database password |
| `DB_NAME` | `github` | `github` | Database name |
| `DB_CONNECTION_LIMIT` | `10` | `10` | MariaDB pool size |

> Use UTF8MB4 — `schema.sql` already sets it. Don't downgrade to utf8 or emojis in commit messages will fail.

For `PROJECTEN_CLI_PATH` and the optional Projecten CLI integration, see [Projecten CLI integration](./PROJECTEN_INTEGRATION.md).

### Sessions

| Variable | Default | Example | Description |
| --- | --- | --- | --- |
| `SESSION_SECRET` | *(none — required)* | `x9f2...zz` | Long random string used to sign session cookies. If unset or equal to the demo value, a warning is logged on startup |
| `PORT` | `3050` | `3050` | HTTP port to listen on |

Generate a strong secret:

```bash
openssl rand -hex 32
```

### Token encryption

| Variable | Default | Example | Description |
| --- | --- | --- | --- |
| `TOKEN_ENCRYPTION_KEY` | *(none — required)* | `base64-or-hex` | 32-byte key for AES-256-GCM encryption of GitHub tokens. Generate with `node scripts/generate-key.js` |

Accepted formats (the key is auto-detected):

| Format | Length | Detected via |
| --- | --- | --- |
| hex | 64 chars | `/^[0-9a-f]+$/i` |
| base64 | 44 chars | `/^[A-Za-z0-9+/=]+$/` |
| raw UTF-8 | exactly 32 chars | byte-length check |

> ⚠️ Losing this key makes every encrypted token unrecoverable. Back it up somewhere safe (password manager, offline note).

### Browse whitelist

| Variable | Default | Example | Description |
| --- | --- | --- | --- |
| `BROWSE_ROOTS` | `/home` | `/home/you,/var/repos` | Comma-separated list of absolute paths the folder browser is allowed to read |

Notes:
- Each entry is `path.resolve()`d, so relative paths become absolute from the CWD.
- `BROWSE_ROOTS=/` disables the whitelist entirely — **not recommended** in production.
- The folder browser API (`/repos/browse`) returns `403` for any path outside these roots.
- This protects against path-traversal: a user cannot browse `/etc` or `/root` unless you explicitly list them.

### Optional global GitHub fallback

| Variable | Default | Example | Description |
| --- | --- | --- | --- |
| `GITHUB_TOKEN` | *(empty)* | `ghp_xxx` | Seeded into `settings.token` on first startup (only if empty). Used as fallback when a user has no own account |
| `GITHUB_USER` | *(empty)* | `MindOfDaanNL` | Seeded into `settings.githubUser` on first startup |

These are **fallbacks only**. Per-user accounts (in `github_accounts`) always take precedence.

### Runtime

| Variable | Default | Description |
| --- | --- | --- |
| `NODE_ENV` | *(unset)* | Set to `production` to enable: secure cookies, `sameSite=none`, no verbose stack traces |

## Adjusting rate limits

Rate limits are defined in `server.js` (not `.env` for now). Adjust them if you have many users:

```js
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 500,
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true, // only failed logins count
});

const syncLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 30,
});
```

| Limiter | Scope | Default | Reasoning |
| --- | --- | --- | --- |
| `globalLimiter` | All requests | 500 / 15 min | DoS protection |
| `authLimiter` | `/login` | 10 / 15 min | Brute-force protection |
| `syncLimiter` | `/repos/*` | 30 / 1 min | Git is expensive |

> The `syncLimiter` is applied via `app.use('/repos', isAuth, syncLimiter, repoRoutes)`. API routes under `/api/*` are not rate-limited beyond the global limiter.

## Example `.env`

A complete, production-ready `.env`:

```dotenv
# MariaDB
DB_HOST=localhost
DB_USER=mindgit
DB_PASSWORD=super-secret-db-password
DB_NAME=github
DB_CONNECTION_LIMIT=10

# Sessions
SESSION_SECRET=a9f3c7e1b2d4f6a8c0e2d4b6f8a0c2e4d6f8a0b2c4e6d8f0a2c4b6e8d0f2a4
PORT=3050

# Encryption
TOKEN_ENCRYPTION_KEY=base64stringFromGenerateKeyScriptHere

# Browse whitelist — only folders MindGit is allowed to see
BROWSE_ROOTS=/home/myuser,/var/repos

# Optional global fallback (seeded on first startup)
GITHUB_TOKEN=
GITHUB_USER=

# Production
NODE_ENV=production
```

## What NOT to put in `.env`

- **Personal Access Tokens of individual GitHub accounts** — add those via the dashboard UI instead, so they get AES-256-GCM encrypted. If you put a raw token in `.env` it works but isn't encrypted.
- **The DB password of another service** — only the MindGit DB credentials belong here.
- **API keys for unrelated services** — MindGit doesn't need them.

## Validating your config

A quick sanity check:

```bash
node -e "
require('dotenv').config();
const c = process.env;
const required = ['DB_HOST','DB_USER','DB_PASSWORD','DB_NAME','SESSION_SECRET','TOKEN_ENCRYPTION_KEY','PORT','BROWSE_ROOTS'];
const missing = required.filter(k => !c[k] || c[k].startsWith('verander-mij'));
if (missing.length) { console.error('Missing/placeholder:', missing.join(', ')); process.exit(1); }
console.log('Config OK');
"
```

If this prints `Config OK` but the app still fails, check the order of startup: `dotenv` is loaded first thing in `db.js` and `server.js`, so all variables are available by then.

---

Next: [Installation Guide](./INSTALL.md) · [Security Notes](./SECURITY.md)
