# API Reference

MindGit exposes a session-authenticated JSON API under `/api/*`. The API is used both internally (by the dashboard's EJS views fetch calls) and externally (by custom clients like mobile apps or automation scripts).

## Authentication

Two methods are supported:

### 1. Session cookie (browser sessions)

When you `POST /api/auth/login`, a session cookie (`connect.sid`) is set. Include it in subsequent requests. CSRF protection applies to all non-GET requests.

### 2. Bearer token (machine clients)

The login response includes a `token` field. Pass it as:

```
Authorization: Bearer <token>
```

Bearer tokens are stored in-memory in the server's `tokens` Map (one entry per login). **They are not persisted** — they vanish when the server restarts.

> Bearer-token requests are CSRF-exempt (the middleware only enforces CSRF for session-cookie requests).

### Common response shape

Every API response uses one of two envelopes:

**Success:**
```json
{ "success": true, "data": { ... } }
```

**Error:**
```json
{ "success": false, "error": "Human-readable message", "code": "ERROR_CODE" }
```

Status codes follow HTTP conventions: `200` OK, `400` bad input, `401` not authenticated, `403` forbidden, `404` not found, `500` server error.

---

## Auth endpoints

### POST `/api/auth/login`

Logs a user in and returns a bearer token.

**Request body:**
```json
{ "username": "admin", "password": "your-password" }
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": 1,
    "username": "admin",
    "language": "nl",
    "token": "f3c9...hex..."
  }
}
```

**Errors:**
- `400` `MISSING_CREDENTIALS` — username or password missing
- `401` `INVALID_CREDENTIALS` — wrong username/password

### POST `/api/auth/logout`

Invalidates the current bearer token and destroys the session.

**Headers:** `Authorization: Bearer <token>` (or session cookie)

**Response:** `{ "success": true, "data": null }`

### GET `/api/auth/me`

Returns the current user (including language preference).

**Response:**
```json
{ "success": true, "data": { "id": 1, "username": "admin", "language": "nl" } }
```

---

## Repo endpoints

All repo routes require authentication (`isApiAuth`).

### GET `/api/repos`

List all repos for the current dashboard user, with live git status.

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "user_id": 1,
      "account_id": 2,
      "name": "mf_server",
      "path": "/home/me/MindGitRepos/MindOfDaanNL/mf_server",
      "remote": "MindOfDaanNL/mf_server",
      "group_name": "servers",
      "created_at": "2025-07-12...",

      "status": "clean",
      "color": "green",
      "icon": "✓",
      "changes": 0,
      "behindCount": 0,
      "aheadCount": 0,
      "branch": "main",
      "remote": "MindOfDaanNL/mf_server",

      "changes": 0,
      "behind_count": 0,
      "ahead_count": 0,
      "gitData": {
        "gitStatus": "",
        "changedFiles": "",
        "logEntries": "abc123 Initial commit..."
      }
    }
  ]
}
```

### GET `/api/repos/:id`

Single repo detail with last 50 sync logs.

**Response:**
```json
{
  "success": true,
  "data": {
    "id": 1,
    "name": "...",
    "path": "...",
    "remote": "...",
    "account_id": 2,
    "status": "clean",
    "changes": 0,
    "behind_count": 0,
    "ahead_count": 0,
    "branch": "main",
    "gitData": { "gitStatus": "", "changedFiles": "", "logEntries": "..." },
    "logs": [
      { "id": 5, "repo_id": 1, "action": "push", "message": "Pushed 2 commits", "created_at": "..." }
    ]
  }
}
```

### GET `/api/repos/:id/status`

Lightweight fresh status — use this for polling.

**Response:**
```json
{
  "success": true,
  "data": {
    "is_git_repo": true,
    "branch": "main",
    "changes": 0,
    "has_uncommitted": false,
    "ahead": 0,
    "behind": 0,
    "status_text": ""
  }
}
```

### POST `/api/repos`

Add an existing local repo to the dashboard.

**Request body:**
```json
{
  "name": "my-existing-project",
  "path": "/home/me/projects/my-existing-project",
  "remote": "MindOfDaanNL/my-existing-project",
  "groupName": "personal",
  "accountId": 2
}
```

| Field | Required | Description |
| --- | --- | --- |
| `name` | ✅ | Friendly name shown on the dashboard |
| `path` | ✅ | Absolute local path (must exist and be inside `BROWSE_ROOTS`) |
| `remote` | ❌ | `owner/repo` form — if set, the local git remote is updated |
| `groupName` | ❌ | Optional tag |
| `accountId` | ❌ | Explicit account binding; if omitted → auto-detect from remote → default |

**Response (200):**
```json
{
  "success": true,
  "data": {
    "name": "my-existing-project",
    "path": "/home/me/projects/my-existing-project",
    "remote": "MindOfDaanNL/my-existing-project",
    "group_name": "personal",
    "account_id": 2
  }
}
```

**Errors:**
- `400` `MISSING_FIELDS` — name or path missing
- `400` `PATH_NOT_FOUND` — local path doesn't exist
- `403` `PATH_NOT_ALLOWED` — path outside `BROWSE_ROOTS`
- `500` `SERVER_ERROR`

### POST `/api/repos/create`

Create a new repo on GitHub AND locally. Pushes the initial commit.

**Request body:**
```json
{
  "repoName": "new-project",
  "description": "A new project",
  "isPrivate": true,
  "groupName": "work",
  "accountId": 2
}
```

| Field | Required | Description |
| --- | --- | --- |
| `repoName` | ✅ | Name of the new repo (becomes the GitHub repo name + subfolder name) |
| `description` | ❌ | GitHub repo description |
| `isPrivate` | ❌ | `true` for private, else public |
| `groupName` | ❌ | Optional tag |
| `accountId` | ❌ | Explicit account; if omitted → default account → legacy fallback |

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": 42,
    "name": "new-project",
    "path": "/home/me/MindGitRepos/me/new-project",
    "remote": "MindOfDaanNL/new-project",
    "group_name": "work",
    "account_id": 2,
    "html_url": "https://github.com/MindOfDaanNL/new-project"
  }
}
```

**Errors:**
- `400` `MISSING_FIELDS` — repoName missing
- `400` `MISSING_SETTINGS` — no account configured and no fallback token
- `400` `INVALID_ACCOUNT` — accountId doesn't exist / no token
- `403` `PATH_NOT_ALLOWED` — auto-built path outside `BROWSE_ROOTS`
- `500` `SERVER_ERROR` — GitHub API error, push failure, etc.

### POST `/api/repos/:id/sync`

Trigger a sync for one repo. Optionally provide a custom commit message.

**Request body (optional):**
```json
{ "commitMessage": "fix: update config" }
```

| Field | Required | Description |
| --- | --- | --- |
| `commitMessage` | ❌ | Custom commit message. Leave empty/omit for auto-generated timestamp. |

**Response:**
```json
{
  "success": true,
  "data": {
    "ok": true,
    "logs": [
      { "msg": "[COMMIT] new-project: wijzigingen gecommit", "type": "success" },
      { "msg": "[PUSHED] new-project: succesvol gepusht", "type": "success" }
    ]
  }
}
```

If a merge conflict occurs:
```json
{
  "success": true,
  "data": {
    "ok": false,
    "reason": "conflict",
    "logs": [
      { "msg": "[CONFLICT] new-project: merge conflicten", "type": "danger" }
    ]
  }
}
```

### GET `/api/repos/:id/branches`

List all local + remote branches.

**Response:**
```json
{
  "success": true,
  "data": {
    "current": "main",
    "branches": ["main", "develop", "feature/x"]
  }
}
```

### POST `/api/repos/:id/branches/switch`

Switch to a different branch.

**Request body:**
```json
{ "branch": "develop" }
```

**Response (200):**
```json
{
  "success": true,
  "data": { "current": "develop", "output": "Switched to branch 'develop'" }
}
```

**Errors:**
- `400` `MISSING_FIELDS` — branch missing
- `400` `SWITCH_FAILED` — branch doesn't exist or uncommitted changes block the switch

### GET `/api/repos/:id/diff`

View the diff for a specific file in a repo.

**Query parameters:**
| Parameter | Required | Description |
| --- | --- | --- |
| `file` | ✅ | Path to the file relative to the repo root |

**Response:**
```json
{
  "success": true,
  "data": {
    "file": "src/index.js",
    "diff": "diff --git a/src/index.js b/src/index.js\nindex abc..def 100644\n--- a/src/index.js\n+++ b/src/index.js\n@@ -1,3 +1,4 @@\n+console.log('hello');\n..."
  }
}
```

### GET `/api/repos/:id/commit`

View details for a specific commit.

**Query parameters:**
| Parameter | Required | Description |
| --- | --- | --- |
| `commit` | ✅ | Full or abbreviated commit hash |

**Response:**
```json
{
  "success": true,
  "data": {
    "hash": "abc123def456...",
    "author": "John Doe",
    "email": "john@example.com",
    "date": "Mon Jul 12 14:30:00 2026 +0200",
    "subject": "feat: add new feature",
    "body": "Detailed description...",
    "files": ["M\tsrc/index.js", "A\tsrc/new-file.js"],
    "shortStat": "2 files changed, 15 insertions(+), 3 deletions(-)"
  }
}
```

### POST `/api/repos/:id/resolve-conflict`

Resolve a merge conflict left behind by an aborted sync.

**Request body:**
```json
{ "strategy": "ours" }
```

| Strategy | Effect |
| --- | --- |
| `ours` | Keep local version for every conflicted file |
| `theirs` | Keep remote version for every conflicted file |
| `abort` | `git merge --abort` — give up and leave it for manual resolution |

**Response:**
```json
{
  "success": true,
  "data": {
    "current": "main",
    "branch": "main",
    "strategy": "ours"
  }
}
```

**Errors:**
- `400` `INVALID_STRATEGY` — strategy not in `ours`/`theirs`/`abort`
- `400` `MERGE_FAILED` — couldn't auto-resolve; manual intervention required
- `400` `PUSH_FAILED` — push after resolution failed

---

## Settings endpoints (legacy)

### GET `/api/settings`

**Response:**
```json
{
  "success": true,
  "data": {
    "githubUser": "MindOfDaanNL",
    "language": "nl",
    "languages": [
      { "code": "nl", "label": "Nederlands" },
      { "code": "en", "label": "English" }
    ],
    "accounts": [
      { "id": 2, "label": "Standaard", "github_user": "MindOfDaanNL", "is_default": 1 }
    ]
  }
}
```

### GET `/api/settings/token`

Returns the fallback token (legacy or global). Useful for trusted desktop clients that need to do direct GitHub API calls.

**Response:**
```json
{ "success": true, "data": { "token": "ghp_..." } }
```

> ⚠️ This is the only endpoint that returns a plaintext token. Don't use it in untrusted clients.

### POST `/api/settings`

Update the legacy single-token.

**Request body:**
```json
{ "token": "ghp_newtoken", "githubUser": "MindOfDaanNL" }
```

---

## Account endpoints (multi-account)

### GET `/api/accounts`

List all accounts for the current user. **Tokens are not returned.**

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "id": 2,
      "label": "Standaard",
      "github_user": "MindOfDaanNL",
      "is_default": 1,
      "created_at": "2025-07-12T..."
    }
  ]
}
```

### POST `/api/accounts`

Create a new account.

**Request body:**
```json
{
  "label": "Work",
  "githubUser": "MyCompanyName",
  "token": "ghp_xxx",
  "isDefault": false
}
```

**Response (200):**
```json
{
  "success": true,
  "data": {
    "id": 5,
    "label": "Work",
    "githubUser": "MyCompanyName",
    "isDefault": false
  }
}
```

> If this is your first account, `isDefault` is automatically set to `true` no matter what you send.

**Errors:**
- `400` `MISSING_FIELDS` — label, githubUser or token missing
- `500` `SERVER_ERROR` — duplicate (user, label) pair or DB error

### PUT `/api/accounts/:id`

Update an account. All fields are optional — send only what you want to change.

**Request body:**
```json
{
  "label": "Werk (updated)",
  "githubUser": "MyCompanyName2",
  "token": "ghp_newtoken",
  "isDefault": true
}
```

> Leave `token` out or send `""` to keep the existing token.

**Response:** Same as POST.

**Errors:**
- `404` `NOT_FOUND` — account doesn't belong to this user
- `500` `SERVER_ERROR`

### DELETE `/api/accounts/:id`

Delete an account. Repos bound to it get `account_id = NULL` (via `ON DELETE SET NULL`), so they fall back to legacy/global tokens.

**Response (200):** `{ "success": true, "data": null }`

**Errors:**
- `404` `NOT_FOUND`

### POST `/api/accounts/:id/default`

Mark an account as the default. All other accounts of this user get `is_default = 0`.

**Response:** `{ "success": true, "data": null }`

---

## Language endpoints

### GET `/api/settings`

Returns the current user's language preference and available languages (see [Settings endpoints](#settings-endpoints-legacy) above).

### POST `/api/settings/language`

Update the UI language for the current user. Persisted in `users.language` and reflected in the session immediately.

**Request body:**
```json
{ "language": "en" }
```

| Field | Required | Description |
| --- | --- | --- |
| `language` | ✅ | One of `"nl"` (Nederlands) or `"en"` (English) |

**Response (200):**
```json
{
  "success": true,
  "data": { "language": "en" }
}
```

**Errors:**
- `400` `INVALID_LANGUAGE` — the value is not one of the supported language codes

---

## Code examples

### cURL

```bash
# Login and save the token
TOKEN=$(curl -s -X POST http://localhost:3050/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"your-password"}' \
  | jq -r .data.token)

# List accounts
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:3050/api/accounts

# Trigger a sync (with optional custom commit message)
curl -s -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"commitMessage":"fix: update config"}' \
  http://localhost:3050/api/repos/1/sync
```

### Node.js (with fetch)

```js
const API = 'http://localhost:3050/api';

// Login
const loginRes = await fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: 'your-password' }),
});
const { data: { token } } = await loginRes.json();

const auth = { Authorization: `Bearer ${token}` };

// List repos
const reposRes = await fetch(`${API}/repos`, { headers: auth });
const { data: repos } = await reposRes.json();
console.log(repos.map(r => r.name));

// Create a repo
await fetch(`${API}/repos/create`, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    repoName: 'test-api-repo',
    accountId: 2,
    isPrivate: true,
  }),
});
```

### Python (with requests)

```python
import requests

API = "http://localhost:3050/api"

s = requests.Session()
s.post(f"{API}/auth/login", json={"username": "admin", "password": "your-password"})
# Session cookie is stored automatically

repos = s.get(f"{API}/repos").json()["data"]
print([r["name"] for r in repos])

s.post(f"{API}/repos/1/sync", json={"commitMessage": "fix: update config"})
```

---

## Rate limits

The API is subject to the same global rate limits as the rest of the app (500 / 15 min per IP). The login endpoint is subject to the auth limiter (10 failed attempts / 15 min). There's no per-endpoint limit beyond that.

If you hit a limit, you'll get a `429 Too Many Requests` with a JSON body explaining when to retry.

---

Next: [Multi-Account Guide](./MULTI_ACCOUNT.md) · [CLI Guide](./CLI.md)