'use strict';

require('dotenv').config();

const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { Server } = require('socket.io');
const rateLimit = require('express-rate-limit');

const pool = require('./db');
const {
  getRepoStatusAsync,
  getRepoDataAsync,
  hasUncommittedChanges,
  syncRepo,
} = require('./lib/git');
const { csrfMiddleware, enforceCsrf } = require('./lib/csrf');
const { notFound, errorHandler } = require('./lib/error');
const { seedSettingsFromEnv } = require('./lib/seed');
const { getUserGitHub, getRepoToken } = require('./lib/settings');
const MariaSessionStore = require('./lib/sessionStore');
const { DEFAULT_LANG, makeT, clientStrings, isSupportedLang } = require('./lib/i18n');
const { logSync, ensureApiTokenTable, ensureNotificationWebhookTable, cleanupApiTokens, cleanupOldSyncLogs } = require('./lib/db-helpers');
const { AUTO_SYNC_INTERVAL, NODE_STALE_AFTER_MS, NODE_SWEEP_INTERVAL_MS } = require('./lib/constants');
const { setSocketIO, setupAgentWebSocket, processQueue, triggerAutoSync } = require('./lib/sync-orchestrator');
const { resetAllNodesOffline, sweepStaleNodes } = require('./lib/node');
const { sendNodeStatusNotification } = require('./lib/notify');
const { getUserTheme, setUserTheme, getThemeCss, THEMES, getGlobalChristmasStatus, setGlobalChristmasStatus } = require('./lib/theme');
const { requireAdmin, loadSessionRole } = require('./lib/rbac');
const { audit, listAudit } = require('./lib/audit');

let agentWss = null;

// --- CORS -------------------------------------------------------------------
// Alleen same-origin requests (of origins op de ALLOWED_ORIGINS-allowlist)
// krijgen CORS-headers. De eerdere `origin: true` + `credentials: true` stond
// willekeurige websites toe geauthenticeerde responses uit te lezen.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function corsMiddleware(req, res, next) {
  const origin = req.headers.origin;
  if (origin) {
    let allowed = allowedOrigins.includes(origin);
    if (!allowed && allowedOrigins.length === 0) {
      // Standaard: alleen dezelfde host als de aangevraagde server.
      try { allowed = new URL(origin).host === req.headers.host; } catch { allowed = false; }
    }
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Expose-Headers', 'Set-Cookie');
      res.append('Vary', 'Origin');
    }
  }
  if (req.method === 'OPTIONS' && res.getHeader('Access-Control-Allow-Origin')) {
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-CSRF-Token,X-XSRF-Token');
    return res.status(204).end();
  }
  next();
}

const authRoutes = require('./routes/auth');
const repoRoutes = require('./routes/repos');
const repoToolsRoutes = require('./routes/repo-tools');
const fileEditorRoutes = require('./routes/file-editor');
const githubRoutes = require('./routes/github');
const backupRoutes = require('./routes/backup');
const apiRoutes = require('./routes/api');
const { cleanupOldBackups, createBackup } = require('./lib/backup');

// --- Rate limiting --------------------------------------------------------

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Te veel requests vanaf dit IP, probeer later opnieuw.',
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  message: 'Te veel inlogpogingen, probeer later opnieuw.',
});

const app = express();
const server = http.createServer(app);

app.set('trust proxy', 1);

app.use(require('helmet')({
  contentSecurityPolicy: false,
}));

const isProduction = String(process.env.NODE_ENV || '').toLowerCase() === 'production';

const sessionSecret = process.env.SESSION_SECRET;
const weakSessionSecret = !sessionSecret
  || sessionSecret.startsWith('verander-mij')
  || sessionSecret.length < 32;

if (weakSessionSecret) {
  if (isProduction) {
    // Geen stille fallback in productie: een voorspelbare signing key maakt
    // het mogelijk om geldige sessiecookies te vervalsen.
    throw new Error(
      'SESSION_SECRET ontbreekt of is te zwak (minimaal 32 tekens en niet de standaardwaarde). '
      + 'Stel een sterke waarde in via .env voordat de app in productie start.'
    );
  }
  console.warn('\x1b[33m[WAARSCHUWING] SESSION_SECRET is niet ingesteld of is nog de standaardwaarde. Stel een sterke waarde in via .env.\x1b[0m');
}

const SESSION_TTL = parseInt(process.env.SESSION_TTL_MS || '7200000', 10);

const sessionStore = new MariaSessionStore({ ttl: Math.floor(SESSION_TTL / 1000) });

const sessionMiddleware = session({
  secret: sessionSecret || 'dev-only-insecure-secret-please-overwrite',
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    maxAge: SESSION_TTL,
    httpOnly: true,
    sameSite: isProduction ? 'none' : 'lax',
    secure: isProduction,
  },
});

// Socket.IO met session support
const io = new Server(server, {
  cors: { origin: true, credentials: true },
  allowRequest: (req, callback) => {
    const origin = req.headers.origin || '';
    const host = req.headers.host || '';
    try {
      callback(null, !origin || new URL(origin).host === host);
    } catch {
      callback(null, false);
    }
  },
});

io.use((socket, next) => {
  sessionMiddleware(socket.request, socket.request.res || {}, (err) => {
    if (err) return next(err);
    if (!socket.request.session?.user) return next(new Error('Login required'));
    next();
  });
});

// Agent WebSocket endpoint (raw ws, geen Socket.IO) - auth via X-Node-Key header
// Agents verbinden naar ws(s)://host/agent
agentWss = setupAgentWebSocket(server);

setSocketIO(io);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Cache-buster voor style.css: volgt de bestandstijd, dus na elke deploy
// (PM2-herstart) krijgen clients automatisch de verse stylesheet.
const CSS_VERSION = (() => {
  try {
    return String(fs.statSync(path.join(__dirname, 'public', 'style.css')).mtimeMs);
  } catch {
    return String(Date.now());
  }
})();

app.use(globalLimiter);
app.use(sessionMiddleware);

app.use(express.urlencoded({ extended: true }));
app.use(express.json({
  limit: '2mb',
  verify: (req, _res, buf) => {
    if (req.path === '/api/webhook/github') req.rawBody = Buffer.from(buf);
  },
}));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor/codemirror/lib', express.static(path.join(__dirname, 'node_modules/codemirror/lib')));
app.use('/vendor/codemirror/mode', express.static(path.join(__dirname, 'node_modules/codemirror/mode')));
app.use('/vendor/codemirror/addon', express.static(path.join(__dirname, 'node_modules/codemirror/addon')));
app.use('/agent/scripts', express.static(path.join(__dirname, 'agent/scripts')));

// Downloadbaar agent-pakket (tar.gz) zodat een node-machine niet het hele
// project nodig heeft. Bevat geen secrets (node_modules wordt uitgesloten).
app.get('/agent/download', (req, res) => {
  const { spawn } = require('child_process');
  res.setHeader('Content-Type', 'application/gzip');
  res.setHeader('Content-Disposition', 'attachment; filename="mindgit-agent.tar.gz"');
  const tar = spawn('tar', ['-czf', '-', '-C', path.join(__dirname, 'agent'), '--exclude=node_modules', '--exclude=.env', '.']);
  tar.stdout.pipe(res);
  tar.on('error', (err) => {
    console.error('[AGENT DOWNLOAD]', err.message);
    if (!res.headersSent) res.status(500).end('Could not create agent package');
  });
  tar.on('close', (code) => {
    if (code !== 0) {
      console.error('[AGENT DOWNLOAD] tar exited with code', code);
      if (!res.headersSent) res.status(500).end('Could not create agent package');
    }
  });
});

app.use((req, res, next) => {
  if (!req.path.startsWith('/api/') && !req.path.startsWith('/repos/browse') && !req.path.startsWith('/repos/diff') && !req.path.startsWith('/repos/commit')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

app.use('/login', authLimiter);

app.use(corsMiddleware);

app.use(flash());

const crypto = require('crypto');

app.get('/health/live', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    process: {
      pid: process.pid,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryRssBytes: process.memoryUsage().rss,
    },
  });
});

app.get('/health/ready', async (_req, res) => {
  let database = 'unreachable';
  try {
    await pool.query('SELECT 1');
    database = 'ok';
  } catch (err) {
    console.error('[HEALTH] Database readiness check failed:', err.message);
  }
  const ready = database === 'ok';
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    database,
    process: {
      pid: process.pid,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryRssBytes: process.memoryUsage().rss,
    },
  });
});

// Verifieer de GitHub webhook-handtekening (X-Hub-Signature-256) tegen het
// geconfigureerde secret. Voorkomt dat onbevoegden een push-event kunnen
// nabootsen en de server zomaar laten pullen/pushen.
function verifyWebhookSignature(req) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) {
    // Geen secret ingesteld => weiger op productie, laat door in dev met warning.
    if (process.env.NODE_ENV === 'production') return false;
    console.warn('[WEBHOOK] GITHUB_WEBHOOK_SECRET niet ingesteld; webhooks onbeveiligd (dev).');
    return null; // null = "niet geconfigureerd" (dev: gewoon doorlaten)
  }
  const header = req.headers['x-hub-signature-256'] || req.headers['x-hub-signature'] || '';
  const prefix = req.headers['x-hub-signature-256'] ? 'sha256=' : 'sha1=';
  if (!header) return false;
  const algo = req.headers['x-hub-signature-256'] ? 'sha256' : 'sha1';
  const raw = Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
  const expected = crypto.createHmac(algo, secret).update(raw).digest('hex');
  if (!header.startsWith(prefix)) return false;
  const supplied = header.slice(prefix.length);
  if (!/^[0-9a-f]+$/i.test(supplied) || supplied.length !== expected.length) return false;
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(supplied, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

// Webhook endpoint voor GitHub push events (geen CSRF nodig; wel signature)
app.post('/api/webhook/github', async (req, res) => {
  const event = req.headers['x-github-event'];
  if (!event) return res.status(400).json({ error: 'Missing X-GitHub-Event header' });

  const sigValid = verifyWebhookSignature(req);
  if (sigValid === false) {
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  if (event !== 'push') return res.status(200).json({ ok: true, ignored: event });

  const payload = req.body;
  const remoteShort = payload.repository && payload.repository.full_name;
  if (!remoteShort) return res.status(200).json({ ok: true, ignored: 'no-repo' });

  try {
    const repos = await pool.query('SELECT * FROM repos WHERE remote = ?', [remoteShort]);
    const socketIO = req.app.get('io');

    for (const repo of repos) {
      const { token } = await getRepoToken(pool, repo);
      await syncRepo(repo, token, { io: socketIO, log: logSync });
      if (socketIO) {
        const st = await getRepoStatusAsync(repo.path, token);
        const rd = await getRepoDataAsync(repo.path);
        socketIO.to(`repo-${repo.id}`).emit('repo-update', {
          id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
          status: st, gitData: rd,
        });
        socketIO.to(`user-watch-${repo.user_id}`).emit('repo-update', {
          id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
          status: st, gitData: rd,
        });
      }
    }

    res.status(200).json({ ok: true, synced: repos.length });
  } catch (err) {
    console.error('Webhook error:', err);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// Desktopclients gebruiken een bearer-token. Browser-sessies mogen de API alleen
// vanaf dezelfde origin gebruiken; CORS alleen voorkomt geen cross-site POSTs.
app.use('/api', (req, res, next) => {
  if (!req.session?.user || /^Bearer\s+/i.test(req.headers.authorization || '')) return next();
  if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).json({ error: 'Cross-site request denied' });
  if (req.headers.origin) {
    try {
      if (new URL(req.headers.origin).host !== req.headers.host) {
        return res.status(403).json({ error: 'Cross-site request denied' });
      }
    } catch {
      return res.status(403).json({ error: 'Invalid origin' });
    }
  }
  next();
}, apiRoutes);

// --- i18n middleware ------------------------------------------------------
// Vóór CSRF gemonteerd: de 403-errorpagina (views/error.ejs) uses t().
app.use((req, res, next) => {
  const lang = req.session.user && isSupportedLang(req.session.user.language)
    ? req.session.user.language
    : DEFAULT_LANG;
  res.locals.lang = lang;
  res.locals.t = makeT(lang);
  res.locals.i18nClient = clientStrings(lang);
  next();
});

app.use(csrfMiddleware());
app.use(enforceCsrf());

app.use((req, res, next) => {
  res.locals.messages = req.flash();
  res.locals.cssVersion = CSS_VERSION;
  res.locals.user = req.session.user || null;
  if (res.locals.csrfToken) {
    res.cookie('XSRF-TOKEN', res.locals.csrfToken, { httpOnly: false, sameSite: 'lax' });
  }
  next();
});

// --- Theme middleware ------------------------------------------------------
app.use(async (req, res, next) => {
  const globalChristmas = await getGlobalChristmasStatus(pool);
  let theme = 'glacier';
  if (req.session.user) {
    theme = await getUserTheme(pool, req.session.user.id);
  } else {
    const cookieMatch = String(req.headers.cookie || '').match(/(?:^|;\s*)mindgit_theme=([^;]+)/);
    if (cookieMatch) {
      const cookieTheme = decodeURIComponent(cookieMatch[1]);
      if (THEMES.includes(cookieTheme)) theme = cookieTheme;
    }
  }
  
  // Override with Christmas theme if enabled and before Dec 26
  const today = new Date();
  const isChristmasSeason = today.getMonth() === 11 && today.getDate() <= 26;
  if (globalChristmas && isChristmasSeason) {
    theme = 'kerst';
  }
  
  res.locals.theme = theme;
  res.locals.themeCss = getThemeCss(theme);
  res.locals.availableThemes = THEMES;
  res.locals.christmasEnabledGlobally = globalChristmas;
  next();
});

// Theme CSS endpoint
app.get('/theme.css', async (req, res) => {
  const theme = req.session.user ? await getUserTheme(pool, req.session.user.id) : 'glacier';
  res.setHeader('Content-Type', 'text/css');
  res.send(getThemeCss(theme));
});

const isAuth = (req, res, next) => {
  if (!req.session.user) {
    // Bewaar alleen dezelfde-origin pagina waar de gebruiker naartoe wilde.
    // Dit voorkomt zowel een open redirect als een extra niet-bestaande bestemming.
    if (req.method === 'GET' && req.originalUrl && req.originalUrl.startsWith('/') && !req.originalUrl.startsWith('//')) {
      req.session.returnTo = req.originalUrl;
    }
    if (req.path !== '/login') {
      req.flash('error', 'Je moet ingelogd zijn.');
    }
    return res.redirect('/login');
  }
  loadSessionRole(req).then(() => next()).catch((err) => {
    console.error('[RBAC] Kon gebruikersrol niet laden:', err.message);
    res.status(503).send('Autorisatie tijdelijk niet beschikbaar. Probeer het later opnieuw.');
  });
};

app.use('/', authRoutes);

app.get('/api/admin/audit', isAuth, requireAdmin, async (req, res) => {
  try {
    res.json({ success: true, data: await listAudit(req.query.limit) });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Auditlog kon niet worden geladen.' });
  }
});

app.get('/repos/settings/audit', isAuth, requireAdmin, async (req, res) => {
  try {
    const logs = await listAudit(req.query.limit);
    const users = await pool.query('SELECT id, username, role FROM users ORDER BY username');
    res.render('audit', { auditLogs: logs, users });
  } catch (err) {
    req.flash('error', 'Auditlog kon niet worden geladen.');
    res.redirect('/repos/settings');
  }
});

app.post('/repos/admin/users/:id/role', isAuth, requireAdmin, async (req, res) => {
  const role = req.body.role === 'admin' ? 'admin' : 'user';
  try {
    if (Number(req.params.id) === req.session.user.id && role !== 'admin') {
      req.flash('error', 'Je kunt je eigen adminrol niet verwijderen.');
      return res.redirect('/repos/settings/audit');
    }
    const [user] = await pool.query('SELECT id, username FROM users WHERE id = ?', [req.params.id]);
    if (!user) {
      req.flash('error', 'Gebruiker niet gevonden.');
      return res.redirect('/repos/settings/audit');
    }
    await pool.query('UPDATE users SET role = ? WHERE id = ?', [role, req.params.id]);
    await audit(req, 'role.changed', { targetType: 'user', targetId: user.id, details: { username: user.username, role } });
    req.flash('success', `Rol van ${user.username} gewijzigd naar ${role}.`);
  } catch (err) {
    req.flash('error', 'Rol wijzigen mislukt.');
  }
  res.redirect('/repos/settings/audit');
});

app.use('/repos', isAuth, repoRoutes);
app.use('/repos', isAuth, repoToolsRoutes);
app.use('/repos', isAuth, fileEditorRoutes);
app.use('/repos', isAuth, githubRoutes);
app.use('/repos', isAuth, backupRoutes);
app.use('/repos', isAuth, require('./routes/profile'));

app.get('/', isAuth, (req, res) => res.redirect('/repos'));
app.get('/dashboard', isAuth, (req, res) => res.redirect('/repos'));

// --- Socket.IO synchronisatie logica --------------------------------------

const autoSyncTimers = new Map();

function getSessionUser(socket) {
  return socket.request && socket.request.session ? socket.request.session.user : null;
}

// Beperk gelijktijdige async taken (git-processen en DB-queries) zodat een
// grote repo-lijst de machine niet verzadigt.
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let index = 0;
  const workerCount = Math.min(limit, items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current], current);
    }
  });
  await Promise.all(workers);
  return results;
}

async function emitAllRepoStatusForUser(socket, userId) {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [userId]);
    // Parallel (met limiet) i.p.v. sequentieel: het dashboard wacht niet meer
    // repo per repo.
    await mapLimit(repos, 4, async (r) => {
      const { token } = await getRepoToken(pool, r);
      const st = await getRepoStatusAsync(r.path, token, { skipFetch: true });
      const rd = await getRepoDataAsync(r.path);
      socket.emit('repo-update', {
        id: r.id, name: r.name, path: r.path, remote: r.remote,
        status: st, gitData: rd,
      });
    });
  } catch (e) {
    // niet fataal
  }
}

let globalWatchInterval = null;
let globalWatchCount = 0;
let globalWatchRunning = false;

io.on('connection', (socket) => {
  const user = getSessionUser(socket);

  socket.on('join-repo', async (repoId) => {
    const id = Number(repoId);
    if (!user || !Number.isSafeInteger(id) || id <= 0) return;
    try {
      const rows = await pool.query('SELECT id FROM repos WHERE id = ? AND user_id = ?', [id, user.id]);
      if (rows.length) socket.join(`repo-${id}`);
    } catch (err) {
      console.error('[SOCKET] join-repo failed:', err);
    }
  });

  socket.on('leave-repo', (repoId) => {
    if (repoId != null) socket.leave(`repo-${repoId}`);
  });

  socket.on('auto-sync-start', async (repoId) => {
    if (!user) return;
    const key = `repo-${repoId}`;
    if (autoSyncTimers.has(key)) return;

    const [repo] = await pool.query('SELECT * FROM repos WHERE id = ? AND user_id = ?', [repoId, user.id]);
    if (!repo) return;

    socket.join(key);
    io.to(key).emit('sync-log', { msg: 'Auto-sync gestart. Scan elke 15 seconden...', type: 'info' });
    io.to(key).emit('auto-sync-status', { active: true });

    const tick = async () => {
      // Token verse ophalen: het kan intussen geroteerd/wijzigen via accounts.
      const { token: freshToken } = await getRepoToken(pool, repo);
      const result = await syncRepo(repo, freshToken, { io, log: logSync });
      if (result.logs && result.logs.length > 1) {
        const st = await getRepoStatusAsync(repo.path, freshToken);
        const rd = await getRepoDataAsync(repo.path);
        io.to(key).emit('repo-update', {
          id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
          status: st, gitData: rd,
        });
      }
    };

    tick().catch(() => {});
    const interval = setInterval(() => tick().catch(() => {}), AUTO_SYNC_INTERVAL);
    autoSyncTimers.set(key, interval);
    if (!socket._autoSyncKeys) socket._autoSyncKeys = new Set();
    socket._autoSyncKeys.add(key);
  });

  socket.on('auto-sync-stop', async (repoId) => {
    const id = Number(repoId);
    if (!user || !Number.isSafeInteger(id) || id <= 0) return;
    try {
      const rows = await pool.query('SELECT id FROM repos WHERE id = ? AND user_id = ?', [id, user.id]);
      if (!rows.length) return;
      const key = `repo-${id}`;
      if (autoSyncTimers.has(key)) {
        clearInterval(autoSyncTimers.get(key));
        autoSyncTimers.delete(key);
        io.to(key).emit('sync-log', { msg: 'Auto-sync gestopt.', type: 'warning' });
        io.to(key).emit('auto-sync-status', { active: false });
      }
    } catch (err) {
      console.error('[SOCKET] auto-sync-stop failed:', err);
    }
  });

  socket.on('join-watch', async () => {
    if (!user) return;
    socket.join(`user-watch-${user.id}`);
    socket.join('watch-all');
    globalWatchCount++;
    if (!globalWatchInterval) {
      globalWatchInterval = setInterval(async () => {
        if (globalWatchRunning) return;
        globalWatchRunning = true;
        try {
          const users = await pool.query('SELECT DISTINCT user_id FROM repos WHERE user_id IS NOT NULL');
          // Per repo parallel (met limiet) i.p.v. één voor één: de watch-pagina
          // voelt directer en de per-repo sync-mutex voorkomt races.
          await mapLimit(users, 4, async ({ user_id: uid }) => {
            const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [uid]);
            await mapLimit(repos, 4, async (repo) => {
              const { token } = await getRepoToken(pool, repo);
              const result = await syncRepo(repo, token, { io, log: logSync });
              if (result.logs && result.logs.length > 1) {
                const st = await getRepoStatusAsync(repo.path, token);
                const rd = await getRepoDataAsync(repo.path);
                io.to(`user-watch-${uid}`).emit('repo-update', {
                  id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
                  status: st, gitData: rd,
                });
                io.to(`repo-${repo.id}`).emit('repo-update', {
                  id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
                  status: st, gitData: rd,
                });
              }
            });
          });
        } catch (e) {
          // interval laat-draaiende; niet laten crashen
        } finally {
          globalWatchRunning = false;
        }
      }, AUTO_SYNC_INTERVAL);
      io.to('watch-all').emit('sync-log', { msg: 'Global Auto-Sync actief. Scan elke 15 seconden.', type: 'info' });
    }
    await emitAllRepoStatusForUser(socket, user.id);
  });

  socket.on('leave-watch', () => {
    if (user) socket.leave(`user-watch-${user.id}`);
    socket.leave('watch-all');
    globalWatchCount = Math.max(0, globalWatchCount - 1);
    if (globalWatchCount <= 0 && globalWatchInterval) {
      clearInterval(globalWatchInterval);
      globalWatchInterval = null;
      globalWatchCount = 0;
      io.to('watch-all').emit('sync-log', { msg: 'Global Auto-Sync gestopt.', type: 'warning' });
    }
  });

  socket.on('disconnect', () => {
    // Auto-sync timers die deze socket startte opruimen; anders blijven ze
    // oneindig draaien nadat het browserpad is gesloten (leak + verouderd token).
    if (socket._autoSyncKeys) {
      for (const key of socket._autoSyncKeys) {
        const timer = autoSyncTimers.get(key);
        if (timer) {
          clearInterval(timer);
          autoSyncTimers.delete(key);
        }
      }
      socket._autoSyncKeys.clear();
    }

    const wasWatching = socket.rooms && socket.rooms.has('watch-all');
    if (wasWatching) {
      globalWatchCount = Math.max(0, globalWatchCount - 1);
      if (globalWatchCount <= 0 && globalWatchInterval) {
        clearInterval(globalWatchInterval);
        globalWatchInterval = null;
        globalWatchCount = 0;
      }
    }
  });
});

app.set('io', io);

// Error handlers (moeten als laatste)
app.use(notFound);
app.use(errorHandler);

const PORT = parseInt(process.env.PORT || '3050', 10);
const HOST = process.env.HOST || '0.0.0.0';
const startupIntervals = new Set();
let shuttingDown = false;

function trackInterval(callback, delay) {
  const interval = setInterval(callback, delay);
  startupIntervals.add(interval);
  return interval;
}

async function runStartupPreflight() {
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.query('SELECT 1');
  } catch (err) {
    throw new Error(`MariaDB preflight mislukt: ${err.message}`);
  } finally {
    if (conn) conn.release();
  }

  if (isProduction) {
    const { getKey } = require('./lib/crypto');
    getKey();
  }
}

(async () => {
  try {
    await runStartupPreflight();

    await seedSettingsFromEnv(pool);

    await sessionStore._ensureTable();
    trackInterval(() => sessionStore.clearExpired().catch(() => {}), 60 * 60 * 1000);

    await ensureApiTokenTable();
    await cleanupApiTokens();
    trackInterval(() => cleanupApiTokens().catch((e) => console.error('[CLEANUP] API-tokens:', e.message)), 6 * 60 * 60 * 1000);

    await ensureNotificationWebhookTable();

    await cleanupOldSyncLogs();
    trackInterval(() => cleanupOldSyncLogs().catch((e) => console.error('[CLEANUP] sync_logs:', e.message)), 24 * 60 * 60 * 1000);

    // Back-ups: dagelijkse retentie-cleanup + optionele automatische back-up.
    try {
      await cleanupOldBackups();
      trackInterval(() => cleanupOldBackups().catch(() => {}), 24 * 60 * 60 * 1000);
      const backupIntervalHours = parseInt(process.env.BACKUP_INTERVAL_HOURS || '0', 10);
      if (backupIntervalHours > 0) {
        trackInterval(() => {
          createBackup(pool)
            .then((m) => console.log(`[BACKUP] Automatische back-up gemaakt: ${m.name}`))
            .catch((e) => console.error('[BACKUP] Automatische back-up mislukt:', e.message));
        }, backupIntervalHours * 60 * 60 * 1000);
      }
    } catch (e) {
      console.warn('Kon back-up schema niet initialiseren:', e.message);
    }

    trackInterval(() => {
      processQueue().then(() => require('./lib/projecten-registration').processNodeRegistrations(pool))
        .catch(e => console.error('[SYNC QUEUE] Error:', e));
    }, 5000);

    try {
      const resetCount = await resetAllNodesOffline(pool);
      if (resetCount > 0) {
        console.log(`[NODES] ${resetCount} node(s) op offline gezet bij startup`);
      }
    } catch (e) {
      console.warn('Kon node-statussen niet resetten:', e.message);
    }

    trackInterval(() => {
      sweepStaleNodes(pool, Math.ceil(NODE_STALE_AFTER_MS / 1000))
        .then((result) => {
          const count = result && typeof result.count === 'number' ? result.count : Number(result) || 0;
          const nodes = (result && result.nodes) || [];
          if (count > 0) console.log(`[NODES] ${count} node(s) offline gezet wegens verouderde heartbeat`);
          for (const node of nodes) {
            sendNodeStatusNotification(pool, 'node_offline', node.name).catch(() => {});
          }
        })
        .catch((e) => console.error('[NODES] Sweep mislukt:', e.message));
    }, NODE_SWEEP_INTERVAL_MS);

    trackInterval(() => {
      triggerAutoSync().catch(e => console.error('[AUTO SYNC NODES] Error:', e));
    }, AUTO_SYNC_INTERVAL);

    server.listen(PORT, HOST, () => {
      console.log(`GitHub Manager draait op http://${HOST}:${PORT}`);
    });
  } catch (e) {
    console.error('[STARTUP] Fatal:', e.stack || e.message);
    try { await pool.end(); } catch {
      // De databaseverbinding kan bij een mislukte startup al gesloten zijn.
    }
    process.exit(1);
  }
})();

async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[SHUTDOWN] Ontvang ${signal}; graceful shutdown gestart.`);

  for (const interval of startupIntervals) clearInterval(interval);
  startupIntervals.clear();
  for (const [, interval] of autoSyncTimers.entries()) clearInterval(interval);
  autoSyncTimers.clear();
  if (globalWatchInterval) {
    clearInterval(globalWatchInterval);
    globalWatchInterval = null;
  }

  if (agentWss) {
    for (const client of agentWss.clients) {
      try { client.close(1001, 'Server shutting down'); } catch {
        // Andere clients blijven sluiten; de server wordt hierna beëindigd.
      }
    }
  }

  try {
    await new Promise((resolve) => io.close(() => resolve()));
  } catch {
    // Socket.IO kan al gesloten zijn; ga door met het sluiten van HTTP en DB.
  }

  await new Promise((resolve) => {
    if (!server.listening) return resolve();
    server.close(() => resolve());
  });

  if (agentWss) {
    try { await new Promise((resolve) => agentWss.close(() => resolve())); } catch {
      // De WebSocket-server kan al gesloten zijn.
    }
  }

  try { await pool.end(); } catch (e) {
    console.error('[SHUTDOWN] Pool sluiten mislukt:', e.message);
  }
  process.exit(0);
}

process.on('SIGTERM', () => { gracefulShutdown('SIGTERM').catch(() => process.exit(1)); });
process.on('SIGINT', () => { gracefulShutdown('SIGINT').catch(() => process.exit(1)); });
