# Multi-Account Guide

MindGit lets you link **multiple GitHub accounts per dashboard user**. Each GitHub account has its own Personal Access Token, and each individual repository is bound to exactly one account.

## Why multi-account?

Common scenarios where you want more than one GitHub account in the same dashboard:

- **Personal + work** — your personal repos and your employer's repos, under different GitHub usernames.
- **Agency / client work** — a separate GitHub account per client with scoped tokens.
- **Organisation bot repos** — one personal account, one machine account used by CI.
- **MindFramework split** — a dedicated account for a project, kept separate from your day-to-day account.

Without multi-account support you'd be forced to manually swap tokens in `.env` every time you push to a different repo. MindGit handles this for you.

---

## The data model

```
users (1) ───< github_accounts (N)
                   │
                   │  account_id (FK)
                   ▼
                repos (N)
```

Each repo belongs to exactly one dashboard user (`user_id`) and optionally one GitHub account (`account_id`). When `account_id` is NULL, sync falls back to:

1. The legacy `users.github_user` + `users.github_token_encrypted` columns
2. The global `settings.token` + `settings.githubUser`

This keeps backwards-compatibility with the old single-token model.

---

## Adding accounts via the dashboard

1. Log in to MindGit.
2. Open the **Instellingen** page from the sidebar.
3. Scroll to **Account toevoegen**.
4. Fill in:
   - **Label** — a friendly name for this account, e.g. `Personal`, `Work`, `MindFramework`. Must be unique per dashboard user.
   - **GitHub gebruikersnaam** — the GitHub login, e.g. `MindOfDaanNL`.
   - **Personal Access Token** — a GitHub PAT with the `repo` scope. See [GitHub's docs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/creating-a-personal-access-token).
   - **Als default account** — check this to use this account by default for new repos when no explicit choice is made.
5. Click **Account Toevoegen**.

The token is encrypted with AES-256-GCM before it hits the database. The plaintext token never leaves the server.

### Default account

The first account you add automatically becomes the default. The default is used when:

- You don't pick an account while creating a new repo
- Auto-detect fails (e.g. the remote owner doesn't match any of your accounts)

To change the default, click **Als default** on another account in the Settings list.

### Editing an account

Click **Bewerken** on an account row. The inline form lets you change:

- Label
- GitHub username
- Token — **leave blank to keep the current token**
- Default flag

### Deleting an account

Click the ✕ button. Confirm. All repos bound to this account have their `account_id` set to NULL by the foreign key (`ON DELETE SET NULL`) — they fall back to the legacy/global token. The account itself is deleted; the local repo files and the dashboard entry are untouched.

---

## Creating a repo with a specific account

1. Go to **Nieuwe Repository**.
2. Pick the account from the **GitHub Account** dropdown at the top.
3. Continue as usual (repo name, description, folder, etc.).

The selected account determines:

- The GitHub user the repo is created under (via the GitHub API `POST /user/repos`)
- The remote URL — `https://github.com/<githubUser>/<repoName>.git`
- The token used for the initial push

A live preview at the top of the form shows the resulting remote URL as you type.

> If you see *"Je hebt nog geen GitHub account gekoppeld"* above the form, you need to add at least one account on the Settings page first.

---

## Adding an existing repo

1. Go to **Repo Toevoegen**.
2. The **GitHub Account** dropdown defaults to **"Auto-detecteren op basis van remote"**.
3. Fill in the local path and optional remote (`owner/repo` form).
4. MindGit inspects the remote owner and auto-binds the matching account if you have one with that GitHub username.
5. If no match is found, the default account is used (or none, leaving `account_id = NULL` for legacy fallback).

You can always override by explicitly selecting an account from the dropdown.

---

## Changing a repo's account later

1. Open any repo via the dashboard (click its name or **Details**).
2. Scroll to the **"Account & groep wijzigen"** section.
3. Pick a different account from the dropdown (or **Legacy fallback** to unset).
4. Optionally change the group/tag.
5. Click **Opslaan**.

The next sync will immediately use the new account's token.

---

## Per-repo token usage during sync

When a sync runs (manual, sync-all, or auto-sync), MindGit's `lib/settings.js` calls `getRepoToken(pool, repo)`:

```
repo.account_id ──► github_accounts.github_token_encrypted ──► decrypt ──► token
                                  │
                                  │  (NULL or not found)
                                  ▼
                          users.github_token_encrypted  (legacy)
                                  │
                                  │  (NULL or not found)
                                  ▼
                          settings.token  (global fallback)
```

The resulting token is never written to disk or to the remote URL. It is injected per git command via `-c http.extraHeader=Authorization: Basic <base64(token:x-oauth-basic)>`. See [SECURITY.md](./SECURITY.md) for the full explanation.

---

## API endpoints for accounts

If you're building a custom client (mobile app, CLI, etc.), these endpoints manage accounts programmatically:

| Method | Endpoint | Body | Returns |
| --- | --- | --- | --- |
| `GET` | `/api/accounts` | — | List of accounts (without tokens) |
| `POST` | `/api/accounts` | `{ label, githubUser, token, isDefault }` | The new account |
| `PUT` | `/api/accounts/:id` | `{ label?, githubUser?, token?, isDefault? }` | Updated account |
| `DELETE` | `/api/accounts/:id` | — | `204 No Content` |
| `POST` | `/api/accounts/:id/default` | — | Marks the account as default |

For repo creation with a specific account, pass `accountId` in the body of `POST /api/repos` or `POST /api/repos/create`.

See [API.md](./API.md) for full request/response examples.

---

## Scopes required on the PAT

GitHub Personal Access Tokens must have at least the **`repo`** scope. This grants:

- Read/write to public and private repos
- Creating new repos via `POST /user/repos`
- Pushing commits
- Fetching/pulling

Additional optional scopes:

| Scope | When you need it |
| --- | --- |
| `workflow` | Repos with GitHub Actions workflows (.github/workflows/*.yml) |
| `read:org` | If you create repos under an organisation owned by this account |
| `delete_repo` | You want the dashboard to be able to delete GitHub repos (currently unused — MindGit only deletes local DB rows) |

> **Fine-grained tokens** (the newer `ghp_...` format with per-repo scopes) also work, as long as you grant the token access to the specific repos it needs to sync.

---

## Rotating a token

1. Open **Instellingen**.
2. Click **Bewerken** on the account whose token you want to rotate.
3. Paste the new token in the **"Nieuwe token"** field.
4. Leave other fields as-is or update them.
5. Click **Opslaan**.

The old token is overwritten (encrypted) in the database. All repos bound to this account will use the new token on the next sync.

---

## Troubleshooting

<details>
<summary><b>"Account toevoegen mislukt: Duplicate entry"</b></summary>

Each (user, label) pair must be unique. Choose a different label, e.g. `Work (2)`.
</details>

<details>
<summary><b>Auto-detect picks the wrong account</b></summary>

Auto-detect matches on the remote's owner. If you have two accounts with the same GitHub username (unlikely), MindGit picks the first one. Manually select the right account in the dropdown instead.
</details>

<details>
<summary><b>After deleting an account, sync fails with "401"</b></summary>

The repos that were bound to the deleted account now fall back to the legacy or global token, which may be empty. Open each repo's view and bind a new account from the dropdown.
</details>

---

Next: [API Reference](./API.md) · [Security Notes](./SECURITY.md)