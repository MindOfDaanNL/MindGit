'use strict';

require('dotenv').config();

const express = require('express');
const session = require('express-session');
const flash = require('connect-flash');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
const rateLimit = require('express-rate-limit');

const pool = require('./db');
const {
  getRepoStatus,
  getRepoData,
  hasUncommittedChanges,
  syncRepo,
} = require('./lib/git');
const { csrfMiddleware, enforceCsrf } = require('./lib/csrf');
const { notFound, errorHandler } = require('./lib/error');
const { seedSettingsFromEnv } = require('./lib/seed');
const { getUserGitHub, getRepoToken } = require('./lib/settings');
const MariaSessionStore = require('./lib/sessionStore');
const { DEFAULT_LANG, makeT, clientStrings, isSupportedLang } = require('./lib/i18n');

const corsMiddleware = require('cors')({
  origin: true,
  credentials: true,
  exposedHeaders: ['Set-Cookie'],
});

const authRoutes = require('./routes/auth');
const repoRoutes = require('./routes/repos');
const apiRoutes = require('./routes/api');

// --- Rate limiting --------------------------------------------------------

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minuten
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

const syncLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minuut
  max: 30,
  message: 'Te veel sync requests, probeer later opnieuw.',
});

const app = express();
const server = http.createServer(app);

// Trust reverse proxy (nginx, etc.) zodat req.ip, req.protocol en
// rate limiting correct werken achter een proxy.
app.set('trust proxy', 1);

// Session config (gedeeld door Express en Socket.IO)
const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret || sessionSecret.startsWith('verander-mij')) {
  // eslint-disable-next-line no-console
  console.warn('\x1b[33m[WAARSCHUWING] SESSION_SECRET is niet ingesteld of is nog de standaardwaarde. Stel een sterke waarde in via .env.\x1b[0m');
}

// Sessie-geldigheid (idle timeout). Standaard 2 uur (7200000 ms),
// overschrijfbaar via SESSION_TTL_MS in .env.
const SESSION_TTL = parseInt(process.env.SESSION_TTL_MS || '7200000', 10);

// Permanente session store in MariaDB zodat sessies restarts en meerdere
// PM2-instances overleven (de standaard MemoryStore wist alles bij een
// herstart, waardoor je direct werd uitgelogd).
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
    sameSite: 'lax',
    secure: false,
  },
});

// Socket.IO met session support
const io = new Server(server, {
  cors: { origin: true, credentials: true },
  allowRequest: (req, callback) => {
    const origin = req.headers.origin || '';
    const host = req.headers.host || '';
    if (!origin || origin.includes(`://${host}`)) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  },
});

io.use((socket, next) => {
  sessionMiddleware(socket.request, socket.request.res || {}, next);
});

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(globalLimiter);
app.use(sessionMiddleware);

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Voorkom dat dynamische HTML-pagina's worden gecached door browser of proxy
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

// async logging helper
async function dbLog(repoId, action, message) {
  try {
    await pool.query('INSERT INTO sync_logs (repo_id, action, message) VALUES (?, ?, ?)', [repoId, action, message]);
  } catch (e) {
    // niet fataal als logging faalt
  }
}

// Webhook endpoint voor GitHub push events (geen CSRF nodig)
app.post('/api/webhook/github', express.json({ limit: '1mb' }), async (req, res) => {
  const event = req.headers['x-github-event'];
  if (!event) return res.status(400).json({ error: 'Missing X-GitHub-Event header' });

  // Alleen push events verwerken
  if (event !== 'push') return res.status(200).json({ ok: true, ignored: event });

  const payload = req.body;
  const remoteShort = payload.repository && payload.repository.full_name;
  if (!remoteShort) return res.status(200).json({ ok: true, ignored: 'no-repo' });

  try {
    const repos = await pool.query('SELECT * FROM repos WHERE remote = ?', [remoteShort]);
    const io = req.app.get('io');

    for (const repo of repos) {
      const { token } = await getRepoToken(pool, repo);
      await syncRepo(repo, token, { io, log: dbLog });
      if (io) {
        const st = getRepoStatus(repo.path, token);
        const rd = getRepoData(repo.path);
        io.to(`repo-${repo.id}`).emit('repo-update', {
          id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
          status: st, gitData: rd,
        });
        io.to(`user-watch-${repo.user_id}`).emit('repo-update', {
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

// API routes voor de desktop app (geen CSRF nodig; sessie-gebaseerd)
app.use('/api', apiRoutes);

app.use(csrfMiddleware());
// CSRF afdwingen voor alle niet-GET requests (geen uitgezonderd)
app.use(enforceCsrf());

app.use((req, res, next) => {
  res.locals.messages = req.flash();
  res.locals.user = req.session.user || null;
  // Cookie met CSRF-token voor fetch-API calls
  if (res.locals.csrfToken) {
    res.cookie('XSRF-TOKEN', res.locals.csrfToken, { httpOnly: false, sameSite: 'lax' });
  }
  next();
});

// --- i18n middleware ------------------------------------------------------
// Stelt res.locals.lang en res.locals.t in voor elke request. Op de
// login- en error-pagina's is er geen ingelogde user, dus daar vallen we
// terug op DEFAULT_LANG. De gekozen taal komt uit req.session.user.language
// (geladen bij login in routes/auth.js).
app.use((req, res, next) => {
  const lang = req.session.user && isSupportedLang(req.session.user.language)
    ? req.session.user.language
    : DEFAULT_LANG;
  res.locals.lang = lang;
  res.locals.t = makeT(lang);
  res.locals.i18nClient = clientStrings(lang);
  next();
});

const isAuth = (req, res, next) => {
  if (!req.session.user) {
    req.flash('error', 'Je moet ingelogd zijn.');
    return res.redirect('/login');
  }
  next();
};

app.use('/', authRoutes);
app.use('/repos', isAuth, syncLimiter, repoRoutes);

app.get('/', isAuth, (req, res) => res.redirect('/dashboard'));
app.get('/dashboard', isAuth, (req, res) => res.redirect('/repos'));

// --- Socket.IO synchronisatie logica --------------------------------------

const autoSyncTimers = new Map();

function getSessionUser(socket) {
  return socket.request && socket.request.session ? socket.request.session.user : null;
}

async function emitAllRepoStatusForUser(socket, userId) {
  try {
    const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [userId]);
    for (const r of repos) {
      const { token } = await getRepoToken(pool, r);
      const st = getRepoStatus(r.path, token);
      const rd = getRepoData(r.path);
      socket.emit('repo-update', {
        id: r.id, name: r.name, path: r.path, remote: r.remote,
        status: st, gitData: rd,
      });
    }
  } catch (e) {
    // niet fataal
  }
}

let globalWatchInterval = null;
let globalWatchCount = 0;

io.on('connection', (socket) => {
  const user = getSessionUser(socket);

  socket.on('join-repo', (repoId) => {
    if (repoId != null) socket.join(`repo-${repoId}`);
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

    const { token } = await getRepoToken(pool, repo);

    socket.join(key);
    io.to(key).emit('sync-log', { msg: 'Auto-sync gestart. Scan elke 15 seconden...', type: 'info' });
    io.to(key).emit('auto-sync-status', { active: true });

    const tick = async () => {
      const st = getRepoStatus(repo.path, token);
      const rd = getRepoData(repo.path);
      io.to(key).emit('repo-update', {
        id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
        status: st, gitData: rd,
      });

      if (hasUncommittedChanges(repo.path) || st.behindCount > 0 || st.aheadCount > 0) {
        await syncRepo(repo, token, { io, log: dbLog });
        const newSt = getRepoStatus(repo.path, token);
        const newRd = getRepoData(repo.path);
        io.to(key).emit('repo-update', {
          id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
          status: newSt, gitData: newRd,
        });
      }
    };

    tick().catch(() => {});
    const interval = setInterval(() => tick().catch(() => {}), 15000);
    autoSyncTimers.set(key, interval);
  });

  socket.on('auto-sync-stop', (repoId) => {
    const key = `repo-${repoId}`;
    if (autoSyncTimers.has(key)) {
      clearInterval(autoSyncTimers.get(key));
      autoSyncTimers.delete(key);
      io.to(key).emit('sync-log', { msg: 'Auto-sync gestopt.', type: 'warning' });
      io.to(key).emit('auto-sync-status', { active: false });
    }
  });

  socket.on('join-watch', async () => {
    if (!user) return;
    socket.join(`user-watch-${user.id}`);
    socket.join('watch-all');
    globalWatchCount++;
    if (!globalWatchInterval) {
      globalWatchInterval = setInterval(async () => {
        try {
          const users = await pool.query('SELECT DISTINCT user_id FROM repos WHERE user_id IS NOT NULL');
          for (const { user_id: uid } of users) {
            const repos = await pool.query('SELECT * FROM repos WHERE user_id = ? ORDER BY group_name, name', [uid]);
            for (const repo of repos) {
              const { token } = await getRepoToken(pool, repo);
              const st = getRepoStatus(repo.path, token);
              const rd = getRepoData(repo.path);
              io.to(`user-watch-${uid}`).emit('repo-update', {
                id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
                status: st, gitData: rd,
              });
              io.to(`repo-${repo.id}`).emit('repo-update', {
                id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
                status: st, gitData: rd,
              });

              if (hasUncommittedChanges(repo.path) || st.behindCount > 0 || st.aheadCount > 0) {
                await syncRepo(repo, token, { io, log: dbLog });
                const newSt = getRepoStatus(repo.path, token);
                const newRd = getRepoData(repo.path);
                io.to(`user-watch-${uid}`).emit('repo-update', {
                  id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
                  status: newSt, gitData: newRd,
                });
                io.to(`repo-${repo.id}`).emit('repo-update', {
                  id: repo.id, name: repo.name, path: repo.path, remote: repo.remote,
                  status: newSt, gitData: newRd,
                });
              }
            }
          }
        } catch (e) {
          // interval laat-draaiende; niet laten crashen
        }
      }, 15000);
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

(async () => {
  // Voer migraties/seeds UIT voor de server gaat luisteren, zodat
  // kolommen zoals users.language bestaan voordat de eerste request
  // binnenkomt.
  try {
    await seedSettingsFromEnv(pool);
  } catch (e) {
    console.warn('Kon seed/migratie niet uitvoeren:', e.message);
  }

  // Zorg dat de sessions-tabel bestaat en ruim verlopen sessies periodiek op.
  try {
    await sessionStore._ensureTable();
    setInterval(() => sessionStore.clearExpired(), 60 * 60 * 1000);
  } catch (e) {
    console.warn('Kon session store niet initialiseren:', e.message);
  }

  server.listen(PORT, () => {
    console.log(`GitHub Manager draait op http://localhost:${PORT}`);
  });
})();

// Netjes afsluiten
process.on('SIGINT', () => {
  for (const [key, interval] of autoSyncTimers.entries()) {
    clearInterval(interval);
    autoSyncTimers.delete(key);
  }
  if (globalWatchInterval) clearInterval(globalWatchInterval);
  process.exit(0);
});
