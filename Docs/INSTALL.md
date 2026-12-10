# Installation Guide

This guide walks you through setting up MindGit from scratch on a fresh Linux server.

## Prerequisites

| Tool | Version | Required | Notes |
| --- | --- | --- | --- |
| [Node.js](https://nodejs.org/) | 18+ | ✅ | Use 20+ for production |
| [MariaDB](https://mariadb.org/) or MySQL | 10+ | ✅ | UTF8MB4 required |
| [Git](https://git-scm.com/) | any recent | ✅ | Must be on `PATH` |
| [PM2](https://pm2.keymetrics.io/) | latest | ⚠️ | Recommended for production |
| `curl` / `wget` | any | ✅ | For cloning the repo |

Check your versions:

```bash
node --version    # v18+ required
mysql --version   # v10+ required
git --version
```

## Step 1 — Clone

```bash
cd /home/your-user
git clone https://github.com/MindOfDaanNL/MindGit.git
cd MindGit
```

## Step 2 — Install dependencies

```bash
npm install
```

This installs Express 5, MariaDB driver, Socket.IO, bcryptjs, connect-flash, express-session, express-rate-limit, dotenv, cors, csrf.

## Step 3 — Create the database

```bash
mysql -u root -p < schema.sql
```

This creates the `github` database with the following tables:

| Table | Purpose |
| --- | --- |
| `users` | Dashboard users (bcrypt-hashed passwords) |
| `github_accounts` | Linked GitHub accounts (multi-account support) |
| `repos` | Managed repositories (with `account_id` FK) |
| `settings` | Global key/value fallback settings |
| `sync_logs` | Per-repo sync history |

Verify:

```bash
mysql -u root -p -e "USE github; SHOW TABLES;"
```

Expected output:

```
+------------------+
| Tables_in_github |
+------------------+
| github_accounts  |
| repos            |
| settings         |
| sync_logs        |
| users            |
+------------------+
```

## Step 4 — Configure environment

```bash
cp .env.example .env
nano .env
```

Required values:

| Variable | Why you need it |
| --- | --- |
| `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Connect to MariaDB |
| `SESSION_SECRET` | Sign session cookies (use a long random string) |
| `TOKEN_ENCRYPTION_KEY` | Encrypt GitHub tokens at rest (see Step 5) |
| `PORT` | HTTP port (default 3050) |
| `BROWSE_ROOTS` | Whitelist of paths the folder browser may access |

Generate a strong `SESSION_SECRET`:

```bash
openssl rand -hex 32
```

## Step 5 — Generate the encryption key

GitHub tokens are encrypted at rest with AES-256-GCM. You need a 32-byte key:

```bash
node scripts/generate-key.js
```

Copy the output into `.env`:

```
TOKEN_ENCRYPTION_KEY=your-base64-or-hex-key-here
```

> ⚠️ **Keep this key safe.** If you lose it, every encrypted token becomes unrecoverable.
> If you rotate it, run the migration script to re-encrypt existing tokens.

## Step 6 — Create a database user (recommended)

For production, don't use `root`:

```bash
mysql -u root -p -e "
  CREATE USER 'mindgit'@'localhost' IDENTIFIED BY 'your-db-password';
  GRANT ALL PRIVILEGES ON github.* TO 'mindgit'@'localhost';
  FLUSH PRIVILEGES;
"
```

Update `.env` to use `mindgit` as `DB_USER`.

## Step 7 — Create an admin user

```bash
node -e "const bcrypt=require('bcryptjs'),pool=require('./db'); bcrypt.hash('your-password',10).then(h=>pool.query('INSERT INTO users (username,password,role) VALUES (?,?,?)',['admin',h,'admin']).then(()=>{console.log('User created');process.exit(0)}).catch(e=>{console.error(e);process.exit(1)}));"
```

You can create more users by repeating the command with different usernames.

## Step 8 — (Optional) Seed a global fallback GitHub token

If you want a shared fallback token (used when no per-user account is configured), add to `.env`:

```
GITHUB_TOKEN=ghp_your_global_token
GITHUB_USER=your-github-username
```

These are seeded into the `settings` table on first startup (only if empty, never overwriting existing values).

## Step 9 — Start the server

### Local / development

```bash
npm start
```

Open <http://localhost:3050> (or the `PORT` from your `.env`).

### Production with PM2

```bash
pm2 start ecosystem.config.js --env production
pm2 save
pm2 startup
```

The PM2 entry runs one forked process, `NODE_ENV=production`, and graceful restart/shutdown settings. PM2 will auto-restart on crash and on server reboot.

Run `npm run check` before deployment. In a running production deployment, `npm run smoke` checks `/health/live` and `/health/ready`.

### Production with systemd (alternative)

Create `/etc/systemd/system/mindgit.service`:

```ini
[Unit]
Description=MindGit Repository Manager
After=network.target mariadb.service

[Service]
Type=simple
User=your-user
WorkingDirectory=/home/your-user/MindGit
Environment=NODE_ENV=production
ExecStart=/usr/bin/node server.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Enable + start:

```bash
sudo systemctl daemon-reload
sudo systemctl enable mindgit
sudo systemctl start mindgit
sudo systemctl status mindgit
```

## Step 10 — Reverse proxy (optional, recommended)

For HTTPS, put MindGit behind Nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name mindgit.example.com;

    ssl_certificate     /etc/letsencrypt/live/mindgit.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/mindgit.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3050;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /socket.io/ {
        proxy_pass http://127.0.0.1:3050;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
    }
}
```

Set `NODE_ENV=production` in `.env` so the app uses `secure` + `sameSite=none` cookies, required for cross-origin with this reverse-proxy setup.

## Step 11 — Add your GitHub accounts

1. Log in with `admin` / `your-password`.
2. Go to **Instellingen** (Settings).
3. Add your first GitHub account — fill in label, username and Personal Access Token.
4. Mark it as default (the first one is default automatically).
5. Add more accounts as needed.

See [MULTI_ACCOUNT.md](./MULTI_ACCOUNT.md) for the full account workflow.

## Troubleshooting

<details>
<summary><b>'TOKEN_ENCRYPTION_KEY is niet ingesteld'</b></summary>

You haven't generated or set the encryption key. Run:
```bash
node scripts/generate-key.js
```
Paste the output into your `.env`.
</details>

<details>
<summary><b>'ECONNREFUSED 127.0.0.1:3306'</b></summary>

MariaDB isn't running. Start it:
```bash
sudo systemctl start mariadb
sudo systemctl enable mariadb
```
</details>

<details>
<summary><b>'Access denied for user'@'localhost'</b></summary>

The DB credentials in `.env` don't match the user you created in Step 6. Re-check `DB_USER` and `DB_PASSWORD`.
</details>

<details>
<summary><b>Folder browser shows nothing / '403 Path out of bounds'</b></summary>

`BROWSE_ROOTS` in `.env` doesn't include the parent folder of your repos. Add the absolute path:
```
BROWSE_ROOTS=/home/your-user,/var/repos
```
Restart the server.
</details>

<details>
<summary><b>Socket.IO connects but no live updates appear</b></summary>

Check the Nginx block for `/socket.io/` includes the `Upgrade` and `Connection: upgrade` headers. Without them, WebSockets fall back to long-polling but no events reach the client.
</details>

<details>
<summary><b>Sync fails with '401 Unauthorized'</b></summary>

The GitHub token is invalid, expired or lacks the `repo` scope. Generate a new one at <https://github.com/settings/tokens>, then update it via **Settings → Bewerken**.
</details>

---

Next: [Configuration Reference](./CONFIGURATION.md) · [Multi-Account Guide](./MULTI_ACCOUNT.md)