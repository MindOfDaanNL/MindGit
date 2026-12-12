# Architecture

This document explains how MindGit fits together internally. Read it if you're contributing or debugging.

## High-level overview

```
┌──────────────────────────────────────────────────────────────────┐
│                          Browser / mobile / CLI                   │
└────────────┬───────────────────────────────────────┬──────────────┘
             │ HTTP (EJS pages, CSRF)                 │ JSON API
             │                                        │ (Bearer / session)
             ▼                                        ▼
┌────────────────────────────┐          ┌──────────────────────────────┐
│      routes/repos.js        │          │        routes/api.js          │
│  (views + form POSTs)       │          │  (JSON for desktop / clients) │
└────────────┬───────────────┘          └────────────┬─────────────────┘
             │                                        │
             │           both share the same service layer
             ▼                                        ▼
┌───────────┬────────────┬─────────────┬─────────────┴────┬────────────┐
│ lib/git.js│ lib/crypto │ lib/settings │ lib/paths.js     │ lib/csrf.js │ lib/i18n.js│
│ (spawnSync│ (AES-GCM)  │ (accounts +  │ (BROWSE_ROOTS    │(double-     │ (NL/EN     │
│  no shell)│            │  getRepoToken)│  whitelist)      │ submit)     │  dict + t())│
└─────┬─────┴─────┬──────┴──────┬──────┴──────────────────┴────────────┘
      │          │             │
      ▼          ▼             ▼
   git CLI    decrypt to     github_accounts
              plain token     users
                              repos
                              settings
                              sync_logs
                              (MariaDB / MySQL)
```

## Layers

### 1. HTTP entry — `server.js`

`server.js` is the composition root. It wires together:

- `express()` app
- `express-session` middleware (shared with Socket.IO so the same session reaches the WebSocket layer)
- `connect-flash` for one-shot messages
- `cors` (origin: true, credentials: true) — for the desktop client
- `rate-limit` (3 limiters — see [SECURITY.md](./SECURITY.md))
- `csrfMiddleware` + `enforceCsrf` from `lib/csrf.js` — mounted **after** `/api/*` so API routes are exempt
- `express.static('public/')`
- `express.urlencoded()` + `express.json()` body parsers
- `i18nMiddleware` from `lib/i18n.js` — injects `res.locals.lang`, `res.locals.t`, `res.locals.i18nClient` on every request so all EJS views can use `<%= t('namespace.key') %>` without per-route plumbing
- View engine: EJS, views in `views/`

Routes mounted:

- `app.use('/', authRoutes)` — `/login`, `/logout`
- `app.use('/api', apiRoutes)` — JSON API; session-cookie requests are origin-checked, bearer-token clients are CSRF-exempt
- `app.use('/repos', isAuth, repoRoutes)` — dashboard, repo pages and core repo operations
- `app.use('/repos', isAuth, repoToolsRoutes)` — staging, commit, tags and gitignore
- `app.use('/repos', isAuth, fileEditorRoutes)` — repository-scoped file workspace
- `app.use('/repos', isAuth, githubRoutes)` — GitHub issues, releases, actions and PR pages
- `app.use('/repos', isAuth, backupRoutes)` — backup management and exports
- `app.get('/dashboard')` → redirect to `/repos`

Socket.IO is set up on the same HTTP server, sharing the session middleware:

```js
const io = new Server(server, { cors: {...} });
io.use((socket, next) => sessionMiddleware(socket.request, socket.request.res || {}, next));
```

### 2. Web routes — `routes/repos.js`

Handles the browser flow. Every route requires `isAuth` (redirects to `/login` if no session).

Key routes:

| Route | Purpose |
| --- | --- |
| `GET /repos` | Dashboard — list repos with live status, accounts map |
| `GET/POST /repos/create` | New repo on GitHub + local + push |
| `GET/POST /repos/add` | Add existing local repo |
| `POST /repos/remove/:id` | Delete the DB row (doesn't touch files) |
| `POST /repos/edit/:id` | Update account + group binding |
| `POST /repos/sync-all` | Bulk sync |
| `POST /repos/sync/:id` | Single sync, returns JSON |
| `GET /repos/status/:id` | JSON status |
| `GET /repos/view/:id` | Detail page |
| `GET /repos/watch` | Auto-sync watch page |
| `GET/POST /repos/settings` | Accounts list + add-account form |
| `POST /repos/accounts/add` `/edit/:id` `/delete/:id` `/default/:id` | Account CRUD |
| `GET /repos/browse` | Folder browser JSON API (whitelisted) |

### 3. JSON API — `routes/api.js`

Same service layer, but returns JSON. Used by the dashboard's fetch calls and by desktop/mobile clients.

Auth via `isApiAuth` — accepts either the session cookie or an `Authorization: Bearer <token>` header. Tokens are stored in an in-memory `Map` (`tokens`) — they vanish on restart. See [API.md](./API.md) for every endpoint.

### 4. Service layer — `lib/`

Each module has one responsibility:

#### `lib/file-editor.js` — repository file operations

The file workspace resolves all paths relative to an owned repository, rejects traversal and symlinks, hides `.git`, limits editable UTF-8 text files to 1 MB, and uses SHA-256 version checks to prevent stale saves. It does not store file contents in MariaDB.

#### `lib/git.js` — git operations

The most security-critical file. All git calls use `spawnSync('git', args, { shell:false })` — never a shell.

- `git(cmd, cwd, timeout, opts)` — tokenize + run; returns trimmed stdout or `null` on failure
- `buildAuthArgs(token)` — returns `['-c', 'http.extraHeader=Authorization: Basic <base64>']` so the token is sent per-invocation **without ever being saved in the remote URL**
- `getRepoStatus(repoPath, token)` — fetch + rev-list ahead/behind + `git status`
- `getRepoData(repoPath)` — last 20 commits + diff
- `syncRepo(repo, token, opts)` — the full commit → pull → push pipeline; emits Socket.IO `sync-log` events

#### `lib/settings.js` — account store

The multi-account layer. New functions in v1.1:

- `listAccountsMeta(pool, userId)` — UI-safe list (no tokens)
- `listAccountsFull(pool, userId)` — server-side only (decrypts tokens)
- `getAccount / getDefaultAccount / addAccount / updateAccount / deleteAccount / setDefaultAccount`
- `getRepoToken(pool, repo)` — the per-repo resolver: tries `repo.account_id` → legacy user token → global fallback

#### `lib/crypto.js` — AES-256-GCM

`encrypt(plaintext)` and `decrypt(ciphertext)` using `TOKEN_ENCRYPTION_KEY`. Format: `enc:<base64(iv|tag|ciphertext)>`. Legacy plaintext values (no `enc:` prefix) are returned as-is by `decrypt()` for backwards-compat.

#### `lib/paths.js` — `BROWSE_ROOTS`

Loads `BROWSE_ROOTS` from `.env`, splits on commas, resolves to absolute. `isWithinRoots(target, roots)` is the single check used everywhere the server reads the filesystem based on user input.

#### `lib/csrf.js` — double-submit cookie

Issues a random token, sets it as `XSRF-TOKEN` cookie (httpOnly=false so client JS can read it), and compares it on every non-GET request against the `_csrf` body field or `X-CSRF-Token` header.

#### `lib/i18n.js` — multi-language UI

Self-contained NL/EN dictionary with ~200 keys. Exports:

- `t(key, lang)` — translate a single key
- `makeT(lang)` — bind a language for repeated lookups
- `clientStrings()` — return all strings for the current language as a JSON-safe object, injected into `window.I18N` on every page via the header partial
- `langList` — `[{ code: 'nl', label: 'Nederlands' }, { code: 'en', label: 'English' }]`

No third-party i18n library is used — the entire dictionary lives in one file.

#### `lib/seed.js` — startup migration

Called from `server.js` on boot (runs **before** `server.listen()` via an async IIFE):

1. Detect plaintext tokens in `settings.svalue` and re-encrypt them
2. If `GITHUB_TOKEN`/`GITHUB_USER` are in `.env` but not in the DB, seed them into `settings` (encrypted)
3. `migrateLanguageColumn()` — adds `users.language VARCHAR(5) NOT NULL DEFAULT 'nl'` if missing (uses a literal `DEFAULT 'nl'` because MariaDB rejects parameterised defaults in ALTER TABLE)

#### `lib/error.js` — 404 + 500 handlers

Pretty EJS error pages. Catches async route errors and logs them.

### 5. Views — `views/`

EJS templates, all extending `partials/header.ejs` + `partials/footer.ejs`. Dark theme CSS lives in `public/style.css`. CDN-free — only the in-house `app.js` plus `socket.io.js` (served by the Socket.IO middleware) run client-side.

### 6. Static — `public/`

- `style.css` — theme + accounts UI
- `app.js` — sidebar toggle, mobile menu, nothing fancy

### 7. CLI — `github.js`

A standalone readline-based menu. Uses `github-repos.json` instead of the DB. Embeds the token in the remote URL (simpler, but **never commit `github-repos.json`**). See [CLI.md](./CLI.md).

### 8. Scripts — `scripts/`

- `generate-key.js` — prints a random 32-byte base64 key for `TOKEN_ENCRYPTION_KEY`
- `migrate-accounts.js` — one-shot migration to multi-account (see [Migration Guide](#migration))
- `migrate-user-tokens.js` — earlier migration for per-user token columns

---

## Request lifecycle: sync a repo

A typical manual sync via the dashboard button:

```
Browser
  │ POST /repos/sync/5 (CSRF + session cookie)
  ▼
routes/repos.js#sync
  │ SELECT * FROM repos WHERE id=5 AND user_id=?
  │ getRepoToken(pool, repo)
  │   └─ SELECT github_token_encrypted FROM github_accounts WHERE id=repo.account_id
  │      decrypt() -> plaintext token
  │ syncRepo(repo, token, { io, log })
  ▼
lib/git.js#syncRepo
  │ git('remote get-url origin', path)
  │   └─ won't contain token, OK
  │ git(['config', 'user.email', ...], path)
  │ if hasUncommittedChanges():
  │     git('add -A', path)
  │     git(['commit', '-m', 'auto-sync: <ts>'], path)
  │ git('fetch origin', path, 15000, { token })
  │   └─ spawnSync('git', ['-c','http.extraHeader=Authorization: Basic <b64>','fetch','origin'], {shell:false})
  │ if behind:
  │     git(['pull','--no-edit','--no-rebase','origin',branch], ...)
  │     if conflict: emit('sync-log', 'CONFLICT'), return {ok:false, reason:'conflict'}
  │ if ahead:
  │     git(['push','origin',branch], ..., { token })
  │ emit('repo-update', ...) to Socket.IO room `repo-5`
  ▼
Browser
  │ socket.io receives 'repo-update' + 'sync-log'
  │ UI updates the status ring + sync console
```

## Request lifecycle: create a repo with a chosen account

```
Browser
  │ POST /repos/create (body: repoName, accountId=2, localPath=...)
  ▼
routes/repos.js#create
  │ getAccount(pool, 2, req.session.user.id) -> { token, githubUser }
  │ https.request POST https://api.github.com/user/repos with token
  │   └─ 201 Created, repo is now on GitHub
  │ fs.mkdirp(localPath/repoName)
  │ git('init', absPath)
  │ git(['remote','add','origin',`https://github.com/${githubUser}/${repoName}.git`], absPath)
  │ git('add -A') + git(['commit','-m','Initial commit'])
  │ git(['push','-u','origin',branch], absPath, 30000, { token })
  │ INSERT INTO repos (user_id, account_id, name, path, remote, group_name)
  ▼
Browser
  │ redirect to /repos with success flash
```

---

## Database schema

```
users
  id (PK)
  username (UNIQUE)
  password (bcrypt hash)
  language (VARCHAR(5) NOT NULL DEFAULT 'nl')  ── per-user UI language
  github_user          ─┐ legacy fallback
  github_token_encrypted├─ (single-account model, kept for backwards compat)
  created_at           ─┘

github_accounts
  id (PK)
  user_id (FK -> users.id ON DELETE CASCADE)
  label
  github_user
  github_token_encrypted
  is_default
  created_at
  UNIQUE(user_id, label)

repos
  id (PK)
  user_id   (FK -> users.id ON DELETE CASCADE)
  account_id (FK -> github_accounts.id ON DELETE SET NULL)
  name
  path
  remote  (varchar 200, format: "owner/repo")
  group_name
  created_at
  UNIQUE(user_id, path)

settings
  skey (PK)
  svalue (TEXT, may contain encrypted tokens)
  updated_at

sync_logs
  id (PK)
  repo_id (FK -> repos.id ON DELETE CASCADE)
  action  (varchar 50)
  message (TEXT)
  created_at
```

---

## Socket.IO events

The client → server and server → client events used by the dashboard's watch page and repo-view.

### Client → server

| Event | Payload | Effect |
| --- | --- | --- |
| `join-repo` | `repoId: number` | Join Socket.IO room `repo-<id>` to receive sync logs for that repo |
| `leave-repo` | `repoId: number` | Leave the room |
| `auto-sync-start` | `repoId: number` | Start a 15s `setInterval` for this repo (per-repo auto-sync) |
| `auto-sync-stop` | `repoId: number` | Stop and clear the interval |
| `join-watch` | — | Subscribe to the global watch (all repos); starts the shared 15s `setInterval` |
| `leave-watch` | — | Unsubscribe; if no subscribers left, the global interval is cleared |

### Server → client

| Event | Payload | Description |
| --- | --- | --- |
| `sync-log` | `{ msg, type }` where `type` is `info`/`success`/`warning`/`danger`/`muted` | Append a line to the sync console |
| `repo-update` | `{ id, name, path, remote, status, gitData }` | Refresh the repo's UI |
| `auto-sync-status` | `{ active: boolean }` | Toggle auto-sync button label |

> Per-repo auto-sync: stored in `autoSyncTimers: Map<string, NodeJS.Timeout>` keyed by `repo-<id>`.
> Global watch: one interval stored in `globalWatchInterval`, shared across all subscribers via rooms `user-watch-<userId>` and `watch-all`.

---

## Migration flows

### Multi-account migration (v1.0 → v1.1)

When upgrading from a legacy single-token install:

```
[node scripts/migrate-accounts.js]
  │
  ├─ tableExists('github_accounts')? ── no ──> CREATE TABLE github_accounts ...
  │                                              │
  ├─ columnExists('repos','account_id')? ── no ──> ALTER TABLE repos ADD COLUMN ...
  │
  ├─ for each user with users.github_token_encrypted set:
  │    └─ if user has no github_accounts yet:
  │         ├─ INSERT INTO github_accounts (..., is_default=1)
  │         └─ UPDATE repos SET account_id = <newId> WHERE user_id=? AND account_id IS NULL
  │
  ├─ if settings.token exists (global fallback):
  │    └─ for each user without any account:
  │         ├─ INSERT github_accounts (token=settings.token, is_default=1)
  │         └─ UPDATE repos SET account_id = <newId>
  │
  ├─ ensure exactly one is_default=1 per user
  │
  └─ done
```

### Language column auto-migration (v1.1 → v1.2)

No manual script needed. On every boot `lib/seed.js` checks for the `users.language` column and adds it if missing:

```
[server.js] async IIFE
  │ seedSettingsFromEnv()     ← encrypt legacy tokens, seed .env values
  │ migrateLanguageColumn()   ← ALTER TABLE users ADD COLUMN language VARCHAR(5) NOT NULL DEFAULT 'nl'
  │ server.listen()           ← now safe to accept requests
```

This runs automatically — no operator action required. See [server.js bootstrap](#1-http-entry--serverjs).

See [MIGRATION steps in README](../README.md#-migration-existing-installs).

---

## Extension points

If you want to extend MindGit:

- **Add a new git operation** → put it in `lib/git.js`, use `spawnSync`, pass `{ token }` via `opts`
- **Add a new sync strategy** → add a method on `syncRepo()` or a sibling, emit `sync-log` events via `io.to('repo-<id>')`
- **Add a new view** → create `views/foo.ejs`, wire `routes/repos.js` with `isAuth`
- **Add a new API endpoint** → add a route in `routes/api.js`, use `isApiAuth` + the same service layer
- **Add a new account field** (e.g. organisation) → extend `github_accounts` schema, update `lib/settings.js` functions, the Settings view, and the Account API routes
- **Use a persistent session store** → swap `express-session`'s default MemoryStore for `connect-mariadb` or `connect-redis` in `server.js`

---

Next: [Project Structure](../README.md#-project-structure) · [Security](./SECURITY.md) · [API Reference](./API.md)
