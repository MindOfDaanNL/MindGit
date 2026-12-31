# MindGit Documentation

Welcome to the MindGit documentation hub. The docs are split into focused files so you can jump straight to what you need.

## 📚 Documentation index

| Document | What it covers | Read if you... |
| --- | --- | --- |
| [**INSTALL.md**](./INSTALL.md) | Step-by-step install guide, prerequisites, PM2/systemd setup, Nginx reverse proxy | are setting up MindGit for the first time |
| [**CONFIGURATION.md**](./CONFIGURATION.md) | Every `.env` variable, what it does, examples, validation | want to tune your config or troubleshoot env issues |
| [**MULTI_ACCOUNT.md**](./MULTI_ACCOUNT.md) | Linking multiple GitHub accounts, per-repo binding, workflow, rotation | manage more than one GitHub identity |
| [**API.md**](./API.md) | Full JSON API reference with request/response examples and code snippets | are building a custom client (mobile, CLI, automation) |
| [**SECURITY.md**](./SECURITY.md) | Token storage, git auth, sessions, CSRF, rate limits, threat model, checklist | are deploying to production or auditing security |
| [**CLI.md**](./CLI.md) | The `node github.js` standalone TUI menu and its options | want to sync from the shell without a browser |
| [**ARCHITECTURE.md**](./ARCHITECTURE.md) | Internal layering, request lifecycles, DB schema, Socket.IO events | are contributing or debugging internals |
| [**FILE_WORKSPACE.md**](./FILE_WORKSPACE.md) | Repository-scoped file browsing and editing, safety limits, agent support | want to edit repository files from the dashboard |
| [**PROJECTEN_INTEGRATION.md**](./PROJECTEN_INTEGRATION.md) | Projecten CLI integration, users, permissions and node setup | want to open MindGit repositories from Projecten CLI |
| [**NODES.md**](./nodes.md) | Manage repos on other machines via agents (clone/create/sync over WebSocket) | want to sync/clone repos to a Windows PC, laptop or remote server |
| [**TROUBLESHOOTING.md**](./TROUBLESHOOTING.md) | Common issues grouped by area with concrete fixes | something isn't working |
| [**CONTRIBUTING.md**](./CONTRIBUTING.md) | Code style, security rules, commit conventions, PR flow | want to submit a PR |
| [**CHANGELOG.md**](./CHANGELOG.md) | Notable changes per release | want to see what changed between versions |

## 🚀 Quick path

**"I just want to run this thing"** → start with [INSTALL.md](./INSTALL.md).

**"Setup done, how do I add my second GitHub account?"** → [MULTI_ACCOUNT.md](./MULTI_ACCOUNT.md).

**"How do I change the UI language?"** → Settings page → first card "Taal / Language". See [API.md](./API.md) §Language endpoints for the API.

**"Something broke"** → [TROUBLESHOOTING.md](./TROUBLESHOOTING.md).

**"I want repos synced to another PC (Windows/laptop/server)"** → [NODES.md](./nodes.md).

**"I want to build my own client"** → [API.md](./API.md).

**"I want to read the source code"** → [ARCHITECTURE.md](./ARCHITECTURE.md) + the [project structure section in the main README](../README.md#-project-structure).

## 🗺️ Suggested reading order

New operator:

1. [INSTALL.md](./INSTALL.md) — get it running
2. [CONFIGURATION.md](./CONFIGURATION.md) — tune `.env`
3. [MULTI_ACCOUNT.md](./MULTI_ACCOUNT.md) — link your GitHub accounts
4. [SECURITY.md](./SECURITY.md) §Security checklist — production hardening
5. [CLI.md](./CLI.md) — optional, for headless sync

Contributor:

1. [ARCHITECTURE.md](./ARCHITECTURE.md) — understand the layers
2. [SECURITY.md](./SECURITY.md) — non-negotiable rules
3. [CONTRIBUTING.md](./CONTRIBUTING.md) — commit + PR flow
4. [CHANGELOG.md](./CHANGELOG.md) — see what's recent

## 📖 External resources

- [Main README](../README.md) — the project overview with badges and feature matrix
- [GitHub repository](https://github.com/MindOfDaanNL/MindGit)
- [Issue tracker](https://github.com/MindOfDaanNL/MindGit/issues)
- [License (MIT)](../LICENSE)

## 🔁 Doc maintenance

When adding a new feature, please update at least:

- [CHANGELOG.md](./CHANGELOG.md) under `[Unreleased]`
- The relevant doc file(s) here
- The [main README](../README.md) if user-facing

If you add a new `.env` variable: update [CONFIGURATION.md](./CONFIGURATION.md) and `.env.example`.
If you add a new DB column: update `schema.sql`, [ARCHITECTURE.md](./ARCHITECTURE.md) §Database schema, and (if applicable) the migration script + [INSTALL.md](./INSTALL.md).
If you add a new API endpoint: document it in [API.md](./API.md).
If you add a new view: mention it in [ARCHITECTURE.md](./ARCHITECTURE.md) §Views and add usage notes where relevant.
If you add or change UI strings: add/update keys in both `nl` and `en` dictionaries in `lib/i18n.js`.
