# CLI Guide

MindGit ships with a standalone terminal menu — `github.js` — for when you just want to sync a few repos from the shell without opening a browser.

The CLI is **independent of the database**. It uses its own config file `github-repos.json` (git-ignored) and is intended for quick local use or for headless servers where you only need the sync features.

## Run it

```bash
node github.js
```

You'll get a coloured terminal menu:

```
╔══════════════════════════════════════╗
║   MindFramework GitHub Manager       ║
╚══════════════════════════════════════╝

Token: ghp_xxxxxx... (ingesteld)
User:  MindOfDaanNL

Repositories:
  1. ✓ mf_server (/home/me/mf_server)
  2. ↑ Discord Bot (/home/me/discord-bot)
  3. ↓ website  (/home/me/website)

Opties:
  1. Nieuwe repository aanmaken (GitHub API + lokaal)
  2. Bestaande repository toevoegen
  3. Repository verwijderen uit lijst
  4. Sync alle repositories (eenmalig)
  5. Watch modus (continue sync elke 15s)
  6. GitHub token instellen
  0. Afsluiten

Keuze:
```

## Menu options

### 1 — Create a new repository

Walks you through:

1. **Repository name** — name to use on GitHub and for the local folder
2. **Description** — optional, used as the GitHub description
3. **Private?** (y/n) — defaults to public
4. **Local path** — absolute path (will be created if it doesn't exist)

The CLI then:

1. Creates the repo on GitHub via `POST /user/repos` (if your token is set)
2. `git init` the local folder (if not already a repo)
3. Configures the git author as `MindFramework Auto-Sync <mindframework@auto.sync>`
4. Adds the remote as `https://<token>@github.com/<user>/<repo>.git`
5. Stage existing files (or creates a `README.md` if empty)
6. Commits with message `"Initial commit"`
7. `git push -u origin <branch>`
8. Adds the repo to `github-repos.json`

> Unlike the web dashboard, the CLI **does** embed the token in the remote URL (it's the simpler legacy implementation). Never commit your `github-repos.json` — it's git-ignored for this reason.

### 2 — Add existing repository

Asks for a friendly name and a local path. If the folder isn't a git repo yet, offers to `git init`. If there's no remote, asks for the GitHub repo name and adds one.

### 3 — Remove repository

Removes the repo **from the config list only** — local files are untouched. You'll be asked to confirm by entering the number.

### 4 — Sync all repositories (one-shot)

Runs a sync pass for every repo in `github-repos.json`. Output is coloured:

```
=== Sync Alle Repositories ===

  [COMMIT] mf_server: wijzigingen gecommit
  [PULL]   mf_server: remote wijzigingen ophalen (2 commits)
  [MERGED] mf_server: remote wijzigingen gemerged
  [PUSHED] mf_server: succesvol gepusht

  [UP-TO-DATE] Discord Bot

Klaar: 2 geslaagd, 0 mislukt
```

Per-repo, the sync flow:

1. Check if it's a git repo (skip if not)
2. Check if a remote is set (skip if not)
3. Add/fix the remote URL (with token)
4. Configure author name/email
5. If uncommitted changes: `git add -A` + `git commit -m "auto-sync: <timestamp>"`
6. `git fetch origin`
7. If behind: `git pull --no-edit --no-rebase origin <branch>`
8. If still ahead: `git push origin <branch>`

Merge conflicts are detected and abort that repo's sync (with a `[CONFLICT]` line listing the files). The repo is left in the conflicted state for manual resolution.

### 5 — Watch mode (continuous sync)

Scans every 15 seconds for repos with uncommitted changes or that are ahead/behind the remote, and syncs them automatically. Press `q` (or `q` + Enter) to stop.

Output:

```
=== Watch Modus Actief ===
Scan elke 15s op wijzigingen. Druk q + Enter om te stoppen.

Gemonitorde repos:
  mf_server → /home/me/mf_server
  Discord Bot → /home/me/discord-bot

[12:34:56]
  [COMMIT] mf_server: wijzigingen gecommit
  [PUSHED] mf_server: succesvol gepusht
....

Watch modus gestopt.
```

Watch mode is ideal for keeping dev folders in sync while you work — save a file, see it pop up in the console 15s later.

### 6 — Set GitHub token

Asks for a new Personal Access Token (with a masked prompt). Stored in plaintext in `github-repos.json`. The username stays as-is unless you also re-enter it via this prompt.

### 0 — Exit

Closes the readline interface and exits cleanly.

## Config file format

`github-repos.json` (next to `github.js`):

```json
{
  "token": "ghp_xxxxxxxxxxxx",
  "githubUser": "MindOfDaanNL",
  "repos": [
    {
      "name": "mf_server",
      "path": "/home/me/mf_server",
      "remote": "MindOfDaanNL/mf_server"
    },
    {
      "name": "Discord Bot",
      "path": "/home/me/discord-bot",
      "remote": "MyCompany/discord-bot"
    }
  ]
}
```

| Field | Description |
| --- | --- |
| `token` | GitHub PAT with `repo` scope (plaintext — that's why this file is git-ignored) |
| `githubUser` | Your GitHub username (used when creating new repos) |
| `repos[].name` | Friendly display name |
| `repos[].path` | Absolute local path |
| `repos[].remote` | `owner/repo` form (no `.git` suffix needed) |

The file is created on first run if it doesn't exist. Edits are atomic — `saveConfig()` writes the whole object back as pretty-printed JSON.

## Differences vs the web dashboard

| Aspect | CLI (`github.js`) | Dashboard (`server.js`) |
| --- | --- | --- |
| Config storage | `github-repos.json` (plaintext) | MariaDB (`github` database) |
| Token storage | Plaintext in JSON | AES-256-GCM encrypted |
| Multi-account | ❌ No — one token | ✅ Yes — multiple accounts |
| Live status | Only when sync runs | Socket.IO live updates |
| Branch switching | ❌ | ✅ |
| Conflict resolution | ❌ — manual | ✅ ours/theirs/abort |
| Auto-sync | Watch mode (15s) | Watch page + per-repo auto-sync |
| Folder browser | Text path only | GUI breadcrumb UI |
| Access | One user (whoever runs it) | Multiple dashboard users |
| Best for | Headless servers, single-user, quick sync | Multi-user, long-running, dashboard |

The CLI and the dashboard **do not share state**. They can manage the same local repos, but their config systems are totally separate. Adding a repo in the CLI doesn't add it to the dashboard and vice versa.

## Back-up beheer, restore en sleutelrotatie

De database-back-up CLI gebruikt veilige bestandenamen, een SHA-256 manifest en expliciete bevestiging:

```bash
node scripts/backup-cli.js verify <mindgit-YYYYMMDD-HHMMSS.sql.gz>
node scripts/backup-cli.js restore <mindgit-YYYYMMDD-HHMMSS.sql.gz>
node scripts/backup-cli.js rotate
```

`verify` controleert gzip-integriteit, de dump-header en -voet, kern-tabellen en het manifest. `restore` vereist eerst een extra verificatie van de geselecteerde backup, maakt automatisch een geverifieerde veiligheidsbackup van de huidige database, en vraagt daarna exact om bevestiging. Restore overschrijft de huidige productie-database; stop MindGit voor herstel en gebruik alleen een geverifieerde backup.

Voor sleutelrotatie:

1. Maak een veilige backup van de database én een offline backup van de oude `.env` key.
2. Laat `node scripts/generate-key.js` een nieuwe 32-byte key genereren.
3. Zet tijdelijk `TOKEN_ENCRYPTION_KEY_NEW=<nieuwe-key>` in `.env`, laat `TOKEN_ENCRYPTION_KEY` op de oude key staan.
4. Draai `node scripts/backup-cli.js rotate`.
5. Na een succesvolle transactie: stop MindGit, zet `TOKEN_ENCRYPTION_KEY` op de nieuwe key, verwijder `TOKEN_ENCRYPTION_KEY_NEW`, en herstart MindGit.

Rotatie verandert alle bekende versleutelde databasewaarden atomair. De CLI maakt en verifieert eerst een pre-rotatie backup. Deel of commit nooit `.env`, oude keys of nieuwe keys.

## Headless usage

Run a one-shot sync from cron:

```bash
# crontab -e
*/15 * * * * cd /home/me/MindGit && /usr/bin/node github.js <<< "4" >> /var/log/mindgit-sync.log 2>&1
```

This sends option `4` (sync all) to stdin and logs output. Adjust the path to `node` if it's elsewhere (`which node`).

## Troubleshooting

<details>
<summary><b>'Token: niet ingesteld (nodig voor API calls)'</b></summary>

Run option 6 to enter your GitHub PAT. It's saved into `github-repos.json` immediately.
</details>

<details>
<summary><b>"Fout bij aanmaken repo: Bad credentials"</b></summary>

Your token is invalid or expired. Generate a new one at <https://github.com/settings/tokens>, then use option 6 to update it.
</details>
<details>
<summary><b>Watch mode exits immediately</b></summary>

`process.stdin.isTTY` is false (you're piping input). Watch mode requires a real TTY for the keypress handler. Run `node github.js` directly in a terminal, not via `echo 5 | node github.js`.
</details>

<details>
<summary><b>Push fails with "Could not read from remote repository"</b></summary>

The remote URL contains a stale token. Open `github-repos.json` and confirm the `token` field is current. Then run option 4 — the sync flow recreates the remote URL with the current token.
</details>

---

Next: [Multi-Account Guide](./MULTI_ACCOUNT.md) · [Installation Guide](./INSTALL.md)