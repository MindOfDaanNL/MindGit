# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.3.5] — 2027-01-01

Groot opruim- en verbetermoment na volledige codebase-analyse (zie
`dev/ANALYSIS-2027-01-01.md`).

### Security
- **XSS fix** in `views/repo-view.ejs`: git-uitvoer (bestandsnamen, commit-regels)
  werd onge-escaped in de DOM gespoten; nu server- en client-side escaping plus
  gedegenereerde click-handlers i.p.v. inline `onclick`.
- **CORS** alleen same-origin by default; optionele `ALLOWED_ORIGINS`-allowlist
  (env). De `cors`-dependency is verwijderd.
- **CSRF-fout** geeft nu echt HTTP 403 (was een 302-redirect die de status
  masquerde).
- **IDOR-fixes**: `/api/nodes/:id/repos` en `/api/repos/:id/nodes` zijn nu
  user-geScopeerd; back-uplijst vergt admin; dode `sync_logs`-delete zonder
  ownership-check verwijderd (FK-cascade dekt het).
- **Commit-parameter** in `/repos/commit/:id` wordt als hex-hash gevalideerd
  (voorkomt argument-injectie in git-args).
- **`BROWSE_ROOTS` fail-closed**: zonder env-var is de folder-browser uit i.p.v.
  stilvallen op de projectmap.
- **`ws` 8.23.4** (DoS-advisories gefixt); `npm audit` = 0 kwetsbaarheden.
- Webhook-URL wordt niet langer (deels) in de logs gelogd (`lib/notify.js`).

### Performance
- **Per-repo sync-mutex**: webhook, auto-sync en global watch kunnen niet langer
  tegelijk op dezelfde repo syncroniseren (index.lock-races).
- **Auto-sync timers** worden opgeruimd bij socket-disconnect (was een leak).
- Auto-sync-timers halen het token per tick verse op (rotatie-veilig).
- Global watch + status-emit draaien parallel (met limiet) i.p.v. sequentieel.
- **GitHub API-requests** hebben nu een timeout (env `GITHUB_API_TIMEOUT_MS`).
- PR-cacheLogica per repo i.p.v. globale lengte (minder nutteloze API-calls).

### Opschoning
- `routes/repos.js` (1614 regels) opgesplitst in `routes/repos/{core,settings,
  insights,nodes,index}.js`; routetabel identiek (verificerbaar via route-diff).
- Dode code verwijderd: `routes/repos/{index,sync,browse}.js` (oud, nooit
  gemount), `enrichRepos`, `views/layouts/base.ejs`, `.eslintrc.json` (legacy),
  dode `POST /repos/repos/:id/sync-all-nodes`, `scripts/sync-shared.js`.
- **Agent bijgewerkt naar v2.1.2** (was 2.0.12): de ingebouwde agent-map is nu
  synchroon met de standalone-repo `MindDev058/Mindgit-agent`; `/agent/download`
  levert dus de huidige agent.
- Agent: stdout van git-commands wordt nu ook geredigeerd; install-scripts
  gebruiken `mktemp` i.p.v. voorspelbare `/tmp`-paden; README-testaantal
  gecorrigeerd; update-manifest geregenereerd.

### Features
- **Profielpagina** `/repos/profile`: wachtwoord wijzigen via het dashboard
  (was alleen mogelijk via de database), met audit-log.
- **Token-valideratie** bij het toevoegen/bewerken van GitHub-accounts:
  `GET /user` valideren; een ongeldig token (401/403) wordt geweigerd.
- **Rate-limit-weergave** per GitHub-account op de accounts-pagina
  (resterende API-aanvragen; het /rate_limit-einde telt niet mee).

### Security (rond)
- **Rate-limiter** op `/api/auth/login` (10/15min, alleen gefaalde pogingen).
- **Logout CSRF-bewaakt**: `GET /logout` vergt nu een geldig CSRF-token.
- **Backup-restore**: ook de gunzip-exitcode telt mee — geen gedeeltelijke
  restore meer bij een afgebroken stream.
- **Merge-conflictresolve**: `diff --name-only -z` + NUL-splitsing; werkt nu
  ook voor bestandsnamen met spaties/quotes.
- **Agent update-signing (v2.1.3)**: update-manifest is Ed25519-ondertekend;
  de agent verifieert vóór toepassing (fail-closed). Zie Docs/SECURITY.md.

### Robuustheid & onderhoud
- **Sync-mutex** extract naar getest module `lib/sync-lock.js` (4 nieuwe tests).
- **Node-queue parallel**: één trage agent blokkeert de andere nodes niet meer.
- `lib/i18n.js` (1462reg) opgesplitst: dictionaries naar `lib/i18n/dict-{nl,en}.js`;
  `lib/theme.js` (592reg): CSS naar `lib/theme-css.js`.

### Docs
- `Docs/test.md` geschreven (was een stub), `Docs/nodes.md` dependency-lijst
  gecorrigeerd, `Docs/SECURITY.md` agent-signing sectie toegevoegd.

## [1.3.3] — 2026-07-15

### Added
- **New logo** — custom `logo.png` replaces the old "MG" text logo. Displayed in the sidebar, login page, favicon, apple-touch-icon, and PWA manifest.
- **2-hour inactivity session timeout** — sessions now expire after 2 hours of inactivity (`rolling: true`, `maxAge: 7200000`). Server or device restart forces re-login.
- **Robuuste session config** — cookie `sameSite` en `secure` hardcoded voor HTTP (`lax`/`false`), `resave: true`, `rolling: true` met 2u `maxAge`. Geen afhankelijkheid meer van `NODE_ENV`.
- **Asynchronous parallel dashboard loading** — `gitAsync()` and `getRepoStatusAsync()` added to `lib/git.js` for non-blocking parallel git operations. Dashboard now runs all repo status checks concurrently via `Promise.all`.

### Changed
- `Dev/logo.png` copied to `public/icons/logo.png`
- `views/partials/header.ejs` — sidebar logo now uses an `<img>` tag; favicon and apple-touch-icon reference `logo.png` instead of `icon.svg`; redundant inline emoji favicon removed.
- `views/login.ejs` — login page logo now uses `<img src="/icons/logo.png">` instead of "MG" text.
- `public/manifest.json` — icon source updated to `logo.png`.
- `public/style.css` — `.sidebar-logo .logo-icon` restyled for image display (`object-fit: contain`); `border-radius` and `box-shadow` removed from sidebar and login logo icons; `.sidebar-backdrop` `display:none` removed (broke mobile backdrop); mobile sidebar `z-index` changed from 9990 to 9999 (was hidden behind backdrop); sidebar `overflow-y: auto` added so content scrolls on mobile.
- `public/app.js` — sidebar nav links now close the sidebar on mobile; backdrop visibility fixed.
- `server.js` — session config: `maxAge` 24h→2h, `rolling: true`, `sameSite: 'lax'`, `secure: false` (fixed cookie rejection on HTTP), `resave: true`.
- `lib/git.js` — `getRepoStatus()` now accepts `opts.skipFetch` to skip `git fetch`; added `gitAsync()` (async spawn) and `getRepoStatusAsync()` for parallel status checks.
- `routes/repos.js` — dashboard route uses `getRepoStatusAsync` with `Promise.all` for parallel execution; `skipFetch: true` to avoid network calls on dashboard load.
- `lib/paths.js` — `isWithinRoots()` now always allows `/` as a valid target path, preventing "Toegang geweigerd" when clicking root breadcrumb.
- `lib/seed.js` — `migratePlaintextToken` is now the first migration step.

### Fixed
- **Cookie rejected on HTTP** — `sameSite` en `secure` hardcoded naar `'lax'` en `false` (was afhankelijk van `NODE_ENV`, waardoor de cookie werd geweigerd op HTTP als `NODE_ENV=production` stond).
- **Mobile sidebar hidden behind backdrop** — sidebar `z-index` on mobile raised to 9999 (was 9990, below backdrop's 9998). Sidebar now visible when opened on phone.
- **Mobile sidebar backdrop invisible** — `display:none` on `.sidebar-backdrop` removed; backdrop is now visible when sidebar opens on mobile.
- **Mobile sidebar not closing on nav click** — sidebar now closes when a navigation link is tapped on mobile.
- **Mobile sidebar cannot scroll** — `overflow-y: auto` added so nav items below the fold are reachable.
- **Access denied when clicking root breadcrumb** — `isWithinRoots()` always allows `/` as a target, so clicking the `/` breadcrumb in the folder browser no longer shows "Toegang geweigerd".
- **"Je moet ingelogd zijn" after session timeout** — redirect is still shown when session expires (expected), but 2h rolling session with DB store drastically reduces false timeouts.

### Known bugs
- **Pull Requests button error** — `/repos/prs` page shows `{"error":"Interne serverfout."}` when opening or interacting with the Pull Requests page.
- **Statistics page empty** — `/repos/stats` shows "No data to display yet" even when repos have commits.
- **Discord Notifications not working** — Discord webhook notifications do not send despite correct configuration.

---

## [Unreleased]

### Added
- Optional Projecten CLI registration for new and added repositories on the server and for agent create/clone flows, with per-node users and separate registration status.
- Repository file workspace with a lazy file tree, self-hosted CodeMirror editor, text file create/rename/delete, atomic saves and stale-write checks.
- File workspace support for online agent repositories over additive protocol v1.0 messages.

### Planned
- Token rotation script with re-encryption
- `trust proxy` support for rate limiting behind Nginx
- Redis/MariaDB session store option for multi-process PM2
- Per-account GitHub API rate-limit display
- Token validation at add-time via `GET /user`

---

## [1.3.3] — 2026-07-12

### Fixed
- **Nginx reverse proxy support** — added `app.set('trust proxy', 1)` in `server.js`. Zonder deze instelling zag Express alleen `127.0.0.1` als client IP, waardoor sessies, rate limiting en `X-Forwarded-*` headers niet correct werkten achter nginx.

### Changed
- `server.js` — `app.set('trust proxy', 1)` toegevoegd na `const app = express()`.

---

## [1.3.2] — 2026-07-12

### Fixed
- **Discord webhook not sending** — added `User-Agent` header to HTTP requests (Discord requires it). Added 10s timeout to prevent hanging. Added `await` to `sendNotification()` calls so errors propagate correctly.
- **Removed Slack entirely** — Slack webhook code, UI field, and i18n keys removed. Only Discord remains.

### Changed
- `lib/notify.js` — completely rewritten: removed `sendSlack()`, added `User-Agent` header, 10s timeout, simpler error flow.
- `views/notifications.ejs` — Slack field removed, only Discord URL remains.
- `routes/repos.js` — Slack settings removed; `sendNotification()` calls are now awaited.
- `lib/i18n.js` — Slack-related translation keys removed from both NL and EN.

---

## [1.3.1] — 2026-07-12

### Added
- **Diff viewer** — click any changed file in the repo view to see a syntax-colored diff in a modal window.
- **Commit detail view** — click any commit in the history to see author, email, date, subject, body, changed files and stats.
- **Flash message auto-dismiss** — success/error messages fade out automatically after 5 seconds.
- **Responsive repo cards** — improved mobile layout for repo grid, badges, and action buttons (better wrapping, full-width buttons on small screens).
- **Notification integrations** — configure a Discord webhook in a new settings page. Notifications are sent on sync failures and merge conflicts.
- **Notification settings page (Discord)** — new `/repos/settings/notifications` page with Discord webhook URL field and sidebar link.

### Changed
- `routes/repos.js` — new endpoints: `GET /repos/diff/:id?file=`, `GET /repos/commit/:id?commit=`, `GET/POST /repos/settings/notifications`.
- `lib/notify.js` — new module: `sendNotification()` sends Discord webhook payload on sync failure.
- `views/repo-view.ejs` — changed files and commits are now clickable (open modal with diff/commit details).
- `views/partials/header.ejs` — shared modal HTML added; flash messages auto-dismiss after 5s.
- `public/style.css` — `repo-grid` now uses `auto-fill, minmax(380px, 1fr)`; improved responsive breakpoints at 768px, 600px, 480px.

---

## [1.3.0] — 2026-07-12

### Added
- **Custom commit messages** — write your own commit message when syncing (repo-view input field or dashboard prompt). Leave empty for auto-generated timestamp.
- **Loading states** — sync buttons are disabled and show a progress indicator while a sync is running, preventing double-clicks.
- **Sync-all confirmation** — a confirm dialog now appears before bulk-syncing all repositories.

### Changed
- `lib/git.js` `syncRepo()` now accepts `opts.commitMessage` — falls back to `auto-sync: ${now}` if empty.

---

## [1.2.0] — 2025-07-12

### Added
- **Multi-language UI** with Dutch (`nl`) and English (`en`) built-in
  - New `lib/i18n.js` module with a ~200-key dictionary, `t()`, `makeT()`, `clientStrings()`
  - `users.language` column (`VARCHAR(5) NOT NULL DEFAULT 'nl'`) — stored per dashboard user
  - Language selector in the Settings page (top card)
  - `POST /repos/settings/language` (web) and `POST /api/settings/language` (API) endpoints
  - Session plumbing: `routes/auth.js` loads `user.language` into `req.session.user` at login
  - `server.js` i18n middleware injects `res.locals.lang`, `res.locals.t`, `res.locals.i18nClient` on every request; client gets `window.I18N` via the header partial
  - All 10 EJS views converted to use `<%= t('namespace.key') %>` instead of hardcoded strings
  - Client-side JS uses `window.I18N` for `alert()`/`confirm()` messages and folder-browser loader text
  - Fallback to `DEFAULT_LANG = 'nl'` on login/error pages before a session exists

### Changed
- `lib/seed.js` now runs **before** `server.listen` (via async IIFE) so column migrations finish before the first request arrives
- `lib/seed.js` `migrateLanguageColumn()` uses a literal `DEFAULT 'nl'` in `ALTER TABLE` (MariaDB doesn't support parameterised defaults)
- `GET /api/settings` response now includes `language` and `languages` fields

### Fixed
- Migration ran after `server.listen`, causing `Unknown column 'language'` errors on first request after upgrade
- `ALTER TABLE ... DEFAULT ?` silently failed on MariaDB — replaced with literal `DEFAULT 'nl'`

---

## [1.1.0] — 2025-07-12

### Added
- **Multi-account GitHub support** — link multiple GitHub accounts per dashboard user
  - New `github_accounts` table (id, user_id, label, github_user, github_token_encrypted, is_default)
  - `repos.account_id` FK to `github_accounts`
  - Account CRUD in the Settings page (add / edit / delete / set-default)
  - Account dropdown on Create Repo + Add Repo pages
  - Live remote URL preview on Create Repo (`github.com/<account>/<reponame>`)
  - Auto-detect account from remote URL on Add Repo
  - Per-repo account edit form in the repo-view
  - `@username` badge on every dashboard card
- **Migration script** `scripts/migrate-accounts.js` for upgrading from the legacy single-token model
- **API endpoints** for accounts:
  - `GET /api/accounts`
  - `POST /api/accounts`
  - `PUT /api/accounts/:id`
  - `DELETE /api/accounts/:id`
  - `POST /api/accounts/:id/default`
- New documentation folder `Docs/` with INSTALL, CONFIGURATION, MULTI_ACCOUNT, API, SECURITY, CLI, ARCHITECTURE, TROUBLESHOOTING, CONTRIBUTING and this CHANGELOG
- Hardened `.gitignore` — covers PM2, session files, database dumps, MindGitRepos folder

### Changed
- All sync flows (server, web routes, API routes) now use `getRepoToken(pool, repo)` instead of a single per-user token — each repo uses its bound account's token
- The global watch interval in `server.js` iterates per-repo to fetch the correct token
- `lib/settings.js` extended with `listAccountsMeta`, `listAccountsFull`, `getAccount`, `getDefaultAccount`, `addAccount`, `updateAccount`, `deleteAccount`, `setDefaultAccount`, `getRepoToken`, `detectAccountForRemote`
- `create-repo.ejs` and `add-repo.ejs` show an account dropdown fed from the route
- `settings.ejs` rewritten to show accounts list + add form + inline edit form
- `dashboard.ejs` shows `@username` badge per repo
- `repo-view.ejs` shows current account + inline edit form
- `public/style.css` extended with `.accounts-list`, `.account-row`, select styling
- README rewritten in English with badges, TOC, screenshot placeholders, feature matrix, security notes, FAQ

### Fixed
- Migration script fixed to use the `INSERT`'s `insertId` directly instead of `LAST_INSERT_ID()` — the latter broke under the MariaDB connection pool (FK violation `ER_NO_REFERENCED_ROW_2` with `account_id=0`)
- Hardcoded `/home/Daan` paths removed from EJS templates — `currentPath` now comes from `BROWSE_ROOTS[0]` via the route handler
- `lib/paths.js` default changed from `/home/Daan` to `/home` (generic)
- `routes/repos.js` `/browse` fallback changed from `/home/Daan` to `/home`

### Security
- Token is never returned by `GET /api/accounts` — only metadata (id, label, github_user, is_default)
- `GET /api/settings/token` remains the only plaintext-token endpoint (for trusted desktop clients); account tokens are never exposed
- All new account routes go through the same CSRF enforcement as existing routes

---

## [1.0.0] — initial release

### Added
- Express 5 + Socket.IO + MariaDB web dashboard
- Sessie-based login with bcrypt password hashing and dummy-hash timing-safe comparison
- CSRF protection on every non-GET request (double-submit cookie pattern)
- Path-traversal protection via `BROWSE_ROOTS` whitelist
- Rate limiting: global (500/15min), auth (10/15min), sync (30/1min)
- AES-256-GCM token encryption at rest (`lib/crypto.js`) with `TOKEN_ENCRYPTION_KEY` from `.env`
- Git operations via `spawnSync` with `shell:false` — token injected per-command via `http.extraHeader=Authorization: Basic <base64>`, never stored in the remote URL
- Dashboard with search, stats cards, status rings, groups, badges
- Create Repo flow (GitHub API + local folder + initial commit + `push -u`)
- Add Existing Repo flow with visual folder browser
- Per-repo view with git status, changed files, commit log, sync logs
- Manual sync (single + bulk) and auto-sync (per-repo + global watch, 15s interval)
- Branch listing + switching
- Conflict detection + `ours` / `theirs` / `abort` resolution
- JSON API under `/api/*` with bearer-token auth for custom clients
- Standalone CLI `github.js` with watch mode
- PM2 configuration + systemd example
- `.env.example` with all variables
- `scripts/generate-key.js`, `scripts/migrate-user-tokens.js`
