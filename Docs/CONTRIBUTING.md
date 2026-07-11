# Contributing

Thanks for considering a contribution! MindGit is a small project but welcomes fixes, features and docs.

## Getting started

1. **Fork** the repo on GitHub: <https://github.com/MindOfDaanNL/MindGit/fork>
2. **Clone** your fork:
   ```bash
   git clone https://github.com/<your-username>/MindGit.git
   cd MindGit
   ```
3. **Add upstream**:
   ```bash
   git remote add upstream https://github.com/MindOfDaanNL/MindGit.git
   ```
4. **Install deps**:
   ```bash
   npm install
   ```
5. **Set up the DB** + `.env` per [INSTALL.md](./INSTALL.md)
6. **Run** locally:
   ```bash
   npm start
   ```

## Code style

### General

- **CommonJS** (`require` / `module.exports`), not ESM
- `'use strict';` at the top of every module
- 2-space indentation
- Single quotes for strings
- Trailing commas in multi-line arrays/objects
- No semicolons (the codebase doesn't use them)
- Line length: keep under ~120 chars when reasonable

### Security rules (mandatory)

These are non-negotiable:

- ❌ Never use `exec()` or `execSync()` with user input
- ✅ All git operations use `spawnSync('git', args, { shell: false })` — see `lib/git.js`
- ✅ All user-supplied paths go through `isWithinRoots()` before filesystem access
- ✅ Never log or return GitHub tokens to the client
- ✅ Every non-GET route under `/repos/*` must have CSRF protection (it's auto-applied by the global middleware, but don't bypass it)
- ✅ Every route that touches a user's data must filter by `user_id` in the SQL query

### i18n (translations)

- All user-facing strings must use the i18n system — no hardcoded text in views.
- **EJS:** `<%= t('namespace.key') %>` (injected globally via `res.locals.t`).
- **Client JS:** `window.I18N.namespaceKey` (injected via header partial). Use `replace('{placeholder}', val)` for dynamic values.
- **Adding a new string:**
  1. Add the key to both `nl` and `en` dictionaries in `lib/i18n.js`
  2. Use it in the view with `<%= t('namespace.key') %>`
  3. If the string appears in client-side JS (alerts, confirms), add it to the `client: true` section so it's exported in `clientStrings()`
- Run `node --check lib/i18n.js` to verify no syntax errors after editing.

### EJS templates

- Use `<%= %>` for HTML-escaped output. Use `<%- %>` **only** for trusted includes (`partials/`), CSRF token fields, or HTML you generated server-side.
- Auto-escape any user-controlled value — repo names, group names, account labels.
- Always include the CSRF field in `<form method="POST">`:
  ```ejs
  <%- (typeof csrfInput !== 'undefined' ? csrfInput : '') %>
  ```

### Database queries

- Use the `pool` from `db.js` — never open a separate connection
- Use parameterised queries with `?` placeholders — never string-concat SQL
- For INSERTs where you need the new id, use the `insertId` from the result, not `LAST_INSERT_ID()` (which is connection-specific and breaks with pooling)

## Running tests

There is no formal test suite yet. At minimum, run a syntax check after every change:

```bash
# All JS files
node --check server.js
node --check db.js
node --check github.js

# Directories
for f in lib/*.js routes/*.js scripts/*.js; do
  node --check "$f"
done
```

### Manual smoke test

1. Start the server: `npm start`
2. Log in to <http://localhost:3050>
3. Add a GitHub account on the Settings page
4. Create a small test repo via the dashboard
5. Trigger a manual sync
6. Open the repo-view page and run auto-sync for 30s
7. Verify the live console updates

If any of those steps fails, you have a regression — fix it before opening the PR.

## Commit messages

Follow the [Conventional Commits](https://www.conventionalcommits.org/) style:

```
<type>(<scope>): <subject>

<body, optional>

<footer, optional>
```

| Type | Use for |
| --- | --- |
| `feat` | A new feature |
| `fix` | A bug fix |
| `docs` | Documentation only |
| `style` | Code style (formatting, no logic change) |
| `refactor` | Code restructuring without behaviour change |
| `perf` | Performance improvement |
| `test` | Adding tests |
| `chore` | Build, deps, scripts |

Examples:

```
feat(accounts): add endpoint to mark account as default
fix(migration): use insertId instead of LAST_INSERT_ID() to avoid FK errors
docs(api): document /api/accounts endpoints with examples
chore(deps): bump express to 5.2.1
```

Keep the subject line under 70 characters, imperative mood ("add", not "added"/"adds").

## Pull request flow

1. **Branch** from `main`:
   ```bash
   git checkout main
   git pull upstream main
   git checkout -b feat/my-feature
   ```
2. **Make your changes** — keep the diff focused. One feature per PR makes review easier.
3. **Run the syntax check** — see above
4. **Commit** with a descriptive message — see above
5. **Push**:
   ```bash
   git push origin feat/my-feature
   ```
6. **Open a PR** on GitHub, base: `MindOfDaanNL/MindGit:main`
7. **Describe** the change: what it does, why, any limitations, any new env vars or DB migrations
8. **Link** to any related issue (`Closes #123`)

### What reviewers check

- ✅ Code style matches the project
- ✅ No shell-exec with user input
- ✅ No path access outside `BROWSE_ROOTS`
- ✅ No token leakage (no plaintext tokens returned to clients, no logging)
- ✅ SQL uses parameterised queries
- ✅ CSRF on new POST routes
- ✅ New `.env` variables added to `.env.example`
- ✅ New DB columns added to `schema.sql`
- ✅ Migration script updated if needed
- ✅ README + Docs updated for user-facing changes
- ✅ `CHANGELOG.md` updated under `[Unreleased]`

## Reporting bugs

Open an issue at <https://github.com/MindOfDaanNL/MindGit/issues> with:

- **Summary** — one sentence
- **Steps to reproduce** — numbered list
- **Expected** — what should happen
- **Actual** — what does happen (include the error message verbatim)
- **Logs** — `pm2 logs MindGit` output around the failure, or relevant browser dev tools screenshot
- **Environment**:
  - MindGit version (or git commit hash)
  - Node.js version (`node --version`)
  - OS (`uname -a`)
  - Behind a reverse proxy? If so, which one and what does the `/socket.io/` block look like?
  - Browser (if UI issue)
- **Config** — relevant `.env` values with secrets redacted (`DB_PASSWORD=***`)

## Suggesting features

Open an issue with the `enhancement` label. Include:

- The use case (what do you want to achieve)
- A proposed API (endpoint name, body shape) if applicable
- Whether you're willing to implement it yourself PR

Good first issues for new contributors:

- Add `app.set('trust proxy', 1)` toggle (small)
- Add token validation at add-time (`GET /user` with the token to check validity before saving)
- Write a unit test for `lib/crypto.js` (using node:test)
- Add a Redis session store option in `server.js`

## Releasing

Maintainers only. The release flow:

1. Update `Docs/CHANGELOG.md` — promote `[Unreleased]` to `[1.2.0] — YYYY-MM-DD`
2. Bump `version` in `package.json`
3. Commit: `chore(release): v1.2.0`
4. Tag: `git tag -a v1.2.0 -m "v1.2.0"`
5. Push: `git push origin main --tags`
6. Draft a GitHub Release with the CHANGELOG excerpt as body
7. Attach the changelog excerpt to the release notes

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](../LICENSE).

---

Next: [Architecture](./ARCHITECTURE.md) · [Security Notes](./SECURITY.md)